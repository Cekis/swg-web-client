// Earlier versions of the page could keep two sets of graphics options. The set of this client goes back into the options file
// before a start, and nothing of the other one is lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeProfilePath } from '../public/native/profile-import.mjs';

// boot.mjs keeps a fixed export list, so its internal helpers are taken from the source as written.
const src = readFileSync(process.env.BOOT_UNDER_TEST ?? new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
const from = src.indexOf('const OPTIONS_FILE = '), to = src.indexOf('\n}\n', src.indexOf('\nfunction editionOptions(')) + 3;
const { savedOptions, editionOptions } = new Function([/^const sameBytes = .*$/m.exec(src)[0], 'const safeErrorText = e => String(e?.message ?? e);',
  src.slice(from, to), 'return { savedOptions, editionOptions };'].join('\n'))();

// The files as those versions left them, and as they themselves prepared them for a start of this client.
const saved = JSON.parse(readFileSync(new URL('./fixtures/options-two-sets.json', import.meta.url), 'utf8'));
const PATHS = { main: '/swg/local_machine_options.iff', other: '/swg/local_machine_options.other.iff', backup: '/swg/local_machine_options.iff.bak' };
const bytes = n => new Uint8Array(Buffer.from(saved.files[n], 'base64'));
function memFs(state) {
  const map = new Map(Object.entries(state).filter(([, n]) => n !== null).map(([k, n]) => [PATHS[k], bytes(n)])), writes = [];
  return { map, writes, fail: null,
    readFile(p) { if (!map.has(p)) throw Error('ENOENT'); return map.get(p).slice(); },
    writeFile(p, data) { writes.push(p); if (this.fail?.(p)) { map.set(p, new Uint8Array(3)); throw Error('no space'); } map.set(p, new Uint8Array(data)); },
    unlink(p) { map.delete(p); } };
}
const all = FS => Object.fromEntries(Object.entries(PATHS).map(([k, p]) => [k, FS.map.has(p) ? Buffer.from(FS.map.get(p)).toString('base64') : null]));
const expected = state => Object.fromEntries(Object.entries(state).map(([k, n]) => [k, n === null ? null : saved.files[n]]));
function start(FS, imported = {}, edition = 'source') {
  const before = savedOptions(FS);
  for (const [k, n] of Object.entries(imported)) if (n !== null) FS.map.set(PATHS[k], bytes(n));
  editionOptions(FS, edition, before);
}

for (const c of saved.cases) test('two sets of options, ' + c.name + ': the same files as before', () => {
  const FS = memFs(c.before);
  start(FS, c.imported);
  assert.deepEqual(all(FS), expected(c.after));
  const once = all(FS); FS.writes.length = 0;
  start(FS); assert.deepEqual(all(FS), once, 'a second start changes nothing'); assert.deepEqual(FS.writes, []);
});
test('one set of options, a damaged file, or Historical Preservation: nothing is written', () => {
  const first = saved.cases[0].before;
  for (const [state, edition] of [[{ main: first.main, other: null, backup: null }, 'source'], [{ main: null, other: null, backup: null }, 'source'], [first, 'historical']]) {
    const FS = memFs(state), old = all(FS); start(FS, {}, edition);
    assert.deepEqual(all(FS), old); assert.deepEqual(FS.writes, []);
  }
  const FS = memFs({ main: first.main, other: null, backup: null }); FS.map.set(PATHS.main, new Uint8Array(40)); start(FS); assert.deepEqual(FS.writes, []);
});
test('two sets of options: each write can fail, and everything is as before', () => {
  const FS0 = memFs({ ...saved.cases[0].before, backup: null }), was = all(FS0), warn = console.warn;
  for (const path of Object.values(PATHS)) {
    const FS = memFs({ ...saved.cases[0].before, backup: null }); let once = true, lines = 0;
    FS.fail = p => p === path && once && !(once = false);
    console.warn = () => { lines++; }; try { start(FS); } finally { console.warn = warn; }
    assert.deepEqual([lines, all(FS)], [1, was], path);
  }
});
test('the files with options can be imported, and are prepared after an import and before the game starts', () => {
  for (const path of Object.values(PATHS)) assert.equal(normalizeProfilePath(path.slice(5)).targetPath, path);
  const at = ['const optionsBefore = hasUserFs ? savedOptions(FS) : null;', 'if (await openFilesPanel(doc, Module, config, bootSignal))', 'if (hasUserFs) editionOptions(FS, config.edition, optionsBefore)', 'Module.callMain(launchArgs)'].map(s => src.indexOf(s));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), String(at));
});

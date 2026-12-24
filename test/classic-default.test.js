// Classic is what a player gets until they choose HD, and HD needs its files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A complete HD library cannot be made here (62 GB, pinned), so the two imports that open it are replaced. The stand-in for
// the reader answers as VisualAssets does: an overlay only for HD, and only when the library is there.
let library;
globalThis.classicDefaultLibrary = () => library;
const fakes = {
  './hd-library.js': 'export const openLibrary = () => globalThis.classicDefaultLibrary();',
  './visual-assets.js': `export class VisualAssets {
    constructor(data, folder, edition) { this.edition = edition; if (edition === 'hd') this.overlay = globalThis.classicDefaultLibrary()?.status; }
    async prepare() { return { archives: 1 }; }
    checkFiles() {}
    async close() {}
  }`,
};
registerHooks({ load(url, context, next) {
  const name = Object.keys(fakes).find(key => url.endsWith('/lib/' + key.slice(2) + '?fake'));
  return name ? { format: 'module', shortCircuit: true, source: fakes[name] } : next(url, context);
}, resolve(name, context, next) {
  const found = next(name, context);
  return Object.hasOwn(fakes, name) && context.parentURL?.endsWith('/lib/game-files.js') ? { ...found, url: found.url + '?fake' } : found;
} });
const { GameFiles } = await import('../lib/game-files.js');
const installed = { status: { visuals: 1, loose: 0 }, check() {} };

function player(t, saved, native = true) {
  const d = mkdtempSync(join(tmpdir(), 'classic-')), client = join(d, 'game'), file = join(d, 'settings.json');
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(client);
  const head = Buffer.alloc(36); head.write('EERT5000', 'latin1');
  writeFileSync(join(client, 'stock.tre'), head);
  writeFileSync(join(client, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n');
  writeFileSync(file, JSON.stringify({ client, ...saved }));
  return new GameFiles({ file, client: '', native });
}

test('installed HD files are not a choice: the first start is Classic', async t => {
  library = installed;
  // with the original client installed, and with the web client alone (its state names an edition only for HD)
  for (const native of [true, false]) {
    const state = await player(t, {}, native).status();
    assert.equal(state.ready, true); assert.equal(state.edition ?? 'historical', 'historical');
  }
});
test('a player who chose HD and has the files gets HD', async t => {
  library = installed;
  assert.equal((await player(t, { edition: 'hd' }).status()).edition, 'hd');
});
test('HD without its files starts Classic, and choosing it is refused', async t => {
  library = undefined;
  const state = await player(t, { edition: 'hd' }).status();
  assert.deepEqual([state.ready, state.edition ?? 'historical', state.issue], [true, 'historical', 'noRemaster']);
  const fresh = player(t); await fresh.status();
  const refused = await fresh.selectEdition('hd');
  assert.deepEqual([refused.edition ?? 'historical', refused.issue], ['historical', 'noRemaster']);
});

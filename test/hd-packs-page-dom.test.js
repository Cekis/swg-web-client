// The HD pack page's own script against a tiny fake document: what the player reads and which buttons work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../public/hd-packs/page.mjs';

function fakeDocument() {
  const make = tag => {
    const el = { tag, textContent: '', hidden: false, disabled: false, children: [], attrs: {}, listeners: {},
      append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; },
      setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, f) { this.listeners[type] = f; },
      querySelector() { return this.body; } };
    return el;
  };
  const ids = Object.fromEntries(['hd-summary', 'hd-message', 'hd-list', 'hd-start', 'hd-pause', 'hd-continue'].map(id => [id, make(id)]));
  ids['hd-list'].hidden = true;
  ids['hd-list'].body = make('tbody');
  return { ids, getElementById: id => ids[id], createElement: make };
}
const status = (over = {}) => ({ state: 'missing', missing: 1, downloadText: '12 MB', diskText: '2.1 GB', freeText: '40 GB', message: '',
  packs: [{ name: 'akilleez_hd_test_a.tre', bytes: 2 ** 30, state: 'missing', download: { bytes: 12 * 2 ** 20, done: 0 }, build: { bytes: 2 ** 30, done: 0 } }], ...over });

test('hd pack page: shows the summary and rows, Start posts with the guard header, Pause shows while working', async t => {
  const doc = fakeDocument(), sent = [];
  let answer = status();
  t.mock.method(globalThis, 'fetch', async (url, init) => { sent.push([url, init.method, init.headers]); return { ok: true, json: async () => answer }; });
  const win = { setTimeout: () => 1, clearTimeout() {} };
  await mount(doc, win);
  assert.equal(doc.ids['hd-summary'].textContent, '1 HD pack is not built yet. Start downloads 12 MB of recipes and needs 2.1 GB of free disk space (40 GB free).');
  assert.equal(doc.ids['hd-list'].hidden, false);
  const row = doc.ids['hd-list'].body.children[0];
  assert.deepEqual(row.children.slice(0, 2).map(c => c.textContent), ['akilleez_hd_test_a.tre', 'Not built']);
  assert.equal(doc.ids['hd-start'].disabled, false);
  assert.equal(doc.ids['hd-pause'].hidden, true);
  assert.equal(doc.ids['hd-continue'].textContent, 'Continue to game without them');
  assert.deepEqual(sent, [['/native/hd-packs.json', 'GET', {}]]);
  answer = status({ state: 'working', message: 'Downloading the recipe for akilleez_hd_test_a.tre.' });
  await doc.ids['hd-start'].listeners.click();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent[1], ['/native/hd-packs/start', 'POST', { 'X-SWG-HD': '1' }]);
  assert.equal(doc.ids['hd-start'].disabled, true);
  assert.equal(doc.ids['hd-pause'].hidden, false);
  assert.equal(doc.ids['hd-message'].textContent, 'Downloading the recipe for akilleez_hd_test_a.tre.');
  answer = status({ state: 'paused', message: 'Paused. Press Start to continue where it stopped.' });
  await doc.ids['hd-pause'].listeners.click();
  await new Promise(r => setImmediate(r));
  assert.equal(doc.ids['hd-start'].textContent, 'Continue');
  assert.equal(doc.ids['hd-pause'].hidden, true);
});

test('hd pack page: a silent gateway is said plainly', async t => {
  const doc = fakeDocument();
  t.mock.method(globalThis, 'fetch', async () => { throw TypeError('fetch failed'); });
  await mount(doc, { setTimeout: () => 1, clearTimeout() {} });
  assert.equal(doc.ids['hd-message'].textContent, 'The game gateway did not answer. Check that it is running, then reload this page.');
});

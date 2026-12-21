import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { visualLoader, priority, previewSubjects } from '../public/visual-loader.js';

test('a crowded scene leaves capacity for commands and prioritizes the room and player through body transfer', async () => {
  const starts = [], blocked = [];
  let active = 0, peak = 0;
  const load = visualLoader(new AbortController().signal, async (url, options) => {
    assert.equal(url, '/api/visual');
    const { key } = JSON.parse(options.body);
    starts.push(key);
    peak = Math.max(peak, ++active);
    const body = Promise.withResolvers();
    if (starts.length <= 3) blocked.push(body);
    else body.resolve();
    const read = async () => { await body.promise; active--; return key; };
    return { ok: true, json: read, arrayBuffer: read };
  });
  const jobs = Array.from({ length: 80 }, (_, i) => load(i, 'model', priority.prop));
  jobs.push(load('player', 'model', priority.player), load('floor', 'texture', priority.room));
  await tick();
  assert.deepEqual(starts, [0, 1, 2]);
  blocked[0].resolve();
  await tick();
  assert.deepEqual(starts.slice(3, 6), ['floor', 'player', 3]);
  for (const body of blocked) body.resolve();
  assert.deepEqual(await Promise.all(jobs), [...Array(80).keys(), 'player', 'floor']);
  assert.equal(peak, 3);
});

test('missing meshes and broken texture transfers free their slots', async () => {
  const load = visualLoader(new AbortController().signal, async (_, { body }) => {
    const { key } = JSON.parse(body);
    if (key === 'missing') return { ok: false };
    if (key === 'slow') throw new DOMException('Timed out', 'TimeoutError');
    return { ok: true, arrayBuffer: async () => { throw Error('Truncated'); }, json: async () => key };
  });
  const results = await Promise.allSettled(['missing', 'slow', 'texture', 'next'].map(key =>
    load(key, key === 'texture' ? 'texture' : 'model', priority.room)));
  assert.deepEqual(results.map(r => r.status), ['rejected', 'rejected', 'rejected', 'fulfilled']);
  assert.equal(results[3].value, 'next');
});

test('ending a session cancels active and queued downloads and prevents late requests', async () => {
  const session = new AbortController();
  let requests = 0;
  const load = visualLoader(session.signal, (_, { signal }) => new Promise((resolve, reject) => {
    requests++;
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const tasks = Array.from({ length: 8 }, (_, i) => load(i, 'model', priority.actor));
  session.abort();
  tasks.push(load('late', 'texture', priority.room));
  const results = await Promise.allSettled(tasks);
  assert.ok(results.every(r => r.status === 'rejected' && r.reason === session.signal.reason));
  assert.equal(requests, 3);
});

test('indoor model status counts shared assets per character and clears when the room changes', () => {
  const { player, actors, stages, badge, controller } = monitor();
  const a = {}, b = {}, terminal = {}, chest = {};
  actors.set('patrol', a).set('watch', b).set('station', terminal).set('chest', chest);
  const suit = stages.start(player), one = stages.start(a), two = stages.start(b);
  const station = stages.start(terminal), box = stages.start(chest);
  assert.equal(badge.textContent, '');
  suit(true);
  stages.refresh(true);
  assert.equal(badge.textContent, 'Loading 4 nearby models…');
  one(true); two(true);
  assert.equal(badge.textContent, 'Loading 2 nearby models…');
  box(false);
  assert.equal(badge.textContent, 'Loading 1 nearby model… · 1 model unavailable');
  station(true);
  assert.equal(badge.textContent, '1 model unavailable');
  actors.clear();
  stages.refresh();
  assert.equal(badge.textContent, '');
  controller.abort();
  assert.equal(badge.removed, true);
});

test('a late model cannot clear a replacement, a context warning or a new room', () => {
  const { player, actors, stages, badge, controller } = monitor();
  stages.refresh(true);
  const stale = stages.start(player);
  const current = stages.start(player);
  stale(false);
  assert.equal(badge.textContent, 'Loading 1 nearby model…');
  const obj = {};
  actors.set(1, obj);
  const old = stages.start(obj);
  stages.refresh(false);
  current(true);
  assert.equal(badge.textContent, '');
  stages.refresh(true);
  assert.equal(badge.textContent, 'Loading 1 nearby model…');
  const next = {};
  actors.set(1, next);
  const done = stages.start(next);
  old(false);
  assert.equal(badge.textContent, 'Loading 1 nearby model…');
  done(true);
  assert.equal(badge.textContent, '');
  const late = stages.start(next);
  stages.refresh(false);
  controller.abort();
  stages.refresh(true);
  late(false);
  assert.equal(badge.textContent, '');
  assert.equal(badge.removed, true);
});

function monitor() {
  const player = {}, actors = new Map(), controller = new AbortController();
  const badge = {
    textContent: '', remove() { this.removed = true; },
    setAttribute(k,v) { assert.deepEqual([k,v], ['role','status']); },
  };
  const anchor = {
    ownerDocument: { createElement(type) { assert.equal(type, 'span'); return badge; } },
    after(node) { assert.equal(node, badge); },
  };
  return { player, actors, badge, controller, stages: previewSubjects(controller.signal, anchor, player, actors) };
}

import test from 'node:test';
import assert from 'node:assert/strict';
const { bindHdFiles, runHdFiles } = await import('../public/native/hd-files.mjs');
function fake() {
  const mem = new SharedArrayBuffer(1 << 20), HEAPU8 = new Uint8Array(mem), w = new Uint32Array(mem); let top = 8, n = 0; const at = {}, get = b => { const p = top; top += (b + 7) & ~7; return p; };
  const ring = get(4 * 65537), on = get(4);
  return { w, ring, at, HEAPU8, _malloc: b => BigInt(get(Number(b))), _free() {}, _swg_hd_add(p, files) { at[n] = get(Math.ceil(files / 32) * 4); return n++; }, _swg_hd_ready: i => BigInt(at[i]), _swg_hd_wanted: () => BigInt(ring), _swg_hd_on: () => BigInt(on),
    ask(k) { const i = Atomics.add(w, ring / 4, 1); Atomics.store(w, ring / 4 + 1 + i % 65536, k + 1); } };
}
const rows = [{ name: 'a.tre', files: 40 }, { name: 'b.tre', files: 10 }];
test('requests go out once, finished files get their mark', async () => {
  const m = fake(), b = bindHdFiles(m, rows), sent = []; const r = runHdFiles(m, b, { every: 1e6, fetcher: async (u, o) => { sent.push([u, JSON.parse(o.body)]); return { ok: true, json: async () => ({ serial: 1, more: false, files: [(1 << 20) | 3], state: {} }) }; } });
  await new Promise(f => setImmediate(f)); m.ask(35); m.ask((1 << 20) | 3); await r.turn(); r.stop();
  assert.deepEqual(sent.at(-1), ['/native/hd/files?since=1', [35, (1 << 20) | 3]]); assert.equal(m.w[m.at[1] / 4], 8); assert.equal(m.w[m.at[0] / 4 + 1], 0);
});
test('a failed call loses no request', async () => {
  const m = fake(), b = bindHdFiles(m, rows); let down = true; const sent = []; const r = runHdFiles(m, b, { every: 1e6, fetcher: async (u, o) => { if (down) throw Error('down'); sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ serial: 0, more: false, files: [], state: {} }) }; } });
  await new Promise(f => setImmediate(f)); m.ask(7); await r.turn(); down = false; m.ask(8); await r.turn(); r.stop(); assert.deepEqual(sent.flat(), [7, 8]);
});
test('more than one page of requests and answers', async () => {
  const m = fake(), b = bindHdFiles(m, [{ name: 'a.tre', files: 20000 }]); let n = 0; const sent = []; const r = runHdFiles(m, b, { every: 1e6, fetcher: async (u, o) => { sent.push(...JSON.parse(o.body)); n++; return { ok: true, json: async () => ({ serial: n, more: n < 3, files: [n], state: {} }) }; } });
  await new Promise(f => setTimeout(f, 5)); for (let i = 0; i < 9000; i++) m.ask(i); await r.turn(); r.stop(); assert.equal(sent.length, 9000); assert.equal(new Set(sent).size, 9000); assert.equal(m.w[m.at[0] / 4] & 14, 14);
});
test('malloc gives a Number, the HD calls want a BigInt', () => {
  const m = fake(), malloc = m._malloc, add = m._swg_hd_add; m._malloc = n => Number(malloc(n)); m._swg_hd_add = (p, n) => { if (typeof p !== 'bigint') throw TypeError('Cannot convert ' + p + ' to a BigInt'); return add(p, n); };
  assert.equal(bindHdFiles(m, rows).packs.length, 2);
});

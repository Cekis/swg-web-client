import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { digest, readIndex, readTable, writeIndex } from '../lib/hd-index.js';
import { createHdStream } from '../lib/hd-stream.js';
import { serve } from './hd-range-server.mjs';

const TAG = 'made-up.1';
function pack(files) { // [name, bytes]
  let at = 36; const names = Buffer.from(files.map(f => f[0] + '\0').join('')), toc = Buffer.alloc(files.length * 24); let n = 0;
  files.forEach(([name, b], i) => { [i, b.length, at, 0, 0, n].forEach((v, j) => toc.writeUInt32LE(v, i * 24 + j * 4)); at += b.length; n += name.length + 1; });
  const head = Buffer.alloc(36); head.write('EERT4000', 'latin1'); [files.length, at, 0, toc.length, 0, names.length, names.length].forEach((v, j) => head.writeUInt32LE(v, 8 + j * 4));
  return Buffer.concat([head, ...files.map(f => f[1]), toc, names]);
}
async function setup(t, opts = {}, serverOpts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hdstream-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const made = [[['a.dds', randomBytes(100000)], ['b.dds', randomBytes(200)], ['c.dds', randomBytes(300000)], ['far.dds', randomBytes(5000)]], [['m.sht', randomBytes(900)], ['only.dds', randomBytes(70000)]]];
  if (opts.big) made[0].splice(3, 0, ['filler.dds', randomBytes(400000)]);
  const packs = made.map((files, i) => {
    const data = pack(files), name = `akilleez_hd_test_0${i + 1}.tre`; writeFileSync(join(dir, name), data);
    const head = data.subarray(0, 36), table = data.subarray(head.readUInt32LE(12)); readTable(head, table, data.length);
    const deps = Buffer.alloc(i ? 8 : 0); if (i) deps.writeUInt32LE((1 << 20 | 1) >>> 0, 4);
    return { name, bytes: data.length, priority: 60 + i, head, table, checks: Buffer.concat(files.map(f => digest(f[1]))), deps };
  });
  const index = readIndex(writeIndex({ tag: TAG, packs })), srv = await serve({ dir, tag: TAG, ...serverOpts }); t.after(() => srv.close());
  const cacheDir = join(dir, 'cache');
  const make = more => createHdStream({ index, cacheDir, base: srv.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, retry: [5], freeBytes: () => 1e12, ...more });
  return { dir, made, index, srv, cacheDir, make };
}
const until = async (f, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (f()) return; await new Promise(r => setTimeout(r, 5)); } assert.fail('timed out: ' + f); };

test('nothing is fetched before start; a wanted file becomes ready and reads back', async t => {
  const { made, srv, make } = await setup(t), s = make();
  s.want([0]); assert.equal(srv.stats.requests, 0); assert.equal(s.state().state, 'none');
  s.start(); await until(() => s.isReady(0, 0));
  assert.ok((await s.read(0, 36, 100036)).bytes.equals(made[0][0][1]));
  assert.equal(s.state().state, 'ready'); assert.deepEqual(s.completed(0).names, ['a.dds']);
});
test('unfinished neighbours are marked in the block they share', async t => {
  const { make } = await setup(t), s = make(); s.want([0]); s.start(); await until(() => s.isReady(0, 0));
  const { dirty } = await s.read(0, 0, 196608); assert.equal(dirty[0], 0); assert.equal(dirty[1], 1); assert.equal(dirty[2], 1);
});
test('a file waits for the file it names, and brings it along', async t => {
  let hold = true; const { make } = await setup(t, {}, { hook: async req => { if (/_02/.test(req.url) && !/=0-35$/.test(req.headers.range)) while (hold) await new Promise(r => setTimeout(r, 5)); } });
  const s = make(); s.want([1 << 20]); assert.equal(s.state().filesWaiting, 2); s.start(); await new Promise(r => setTimeout(r, 50)); assert.equal(s.isReady(1, 0), false);
  hold = false; await until(() => s.isReady(1, 0)); assert.ok(s.isReady(1, 1));
});
test('one needed file complete does not make its user ready', async t => {
  const { made, make, cacheDir, index } = await setup(t); const s = make(); s.want([1 << 20]); s.start(); await until(() => s.isReady(1, 0)); s.stop();
  const h = index.packs[1].checks.toString('hex', 16, 32); rmSync(join(cacheDir, h.slice(0, 2), h));
  const again = make(); assert.equal(again.isReady(1, 0), false); assert.equal(again.isReady(1, 1), false);
});
test('damaged bytes are never used, and are asked for once more', async t => {
  let harm = 1; const { make, made } = await setup(t, {}, { hook: async (req, res) => {
    const r = /=(\d+)-(\d+)$/.exec(req.headers.range); if (+r[1] < 36 || !harm) return false; harm = 0;
    const n = r[2] - r[1] + 1; res.writeHead(206, { 'Content-Range': `bytes ${r[1]}-${r[2]}/${36 + 405200 + 4 * 24 + 26}`, 'Content-Length': n }); res.end(Buffer.alloc(n)); return true; } });
  const s = make(); s.want([0]); s.start(); await until(() => s.isReady(0, 0)); assert.equal(harm, 0); assert.ok((await s.read(0, 36, 100036)).bytes.equals(made[0][0][1]));
});
test('always damaged: left out, the rest goes on, and the reason is given', async t => {
  const { make, index } = await setup(t); index.packs[0].checks.fill(0, 0, 16); const s = make();
  s.want([0, 3]); s.start(); await until(() => s.isReady(0, 3)); await until(() => s.state().reasonCode === 'checksum'); assert.equal(s.isReady(0, 0), false); assert.equal(s.state().filesWaiting, 0);
});
test('offline: says so, keeps asking, and continues when the line is back', async t => {
  let down = true; const { make } = await setup(t, {}, { hook: async req => { if (down) { req.socket.destroy(); return true; } } });
  const s = make(); s.want([2]); s.start(); await until(() => s.state().reasonCode === 'offline'); assert.equal(s.isReady(0, 2), false);
  down = false; await until(() => s.isReady(0, 2)); assert.equal(s.state().reasonCode, undefined);
});
test('429 with Retry-After is obeyed', async t => {
  let first = 0; const { make } = await setup(t, {}, { hook: async (req, res, stats, done) => { if (/=0-35$/.test(req.headers.range) || first) return false; first = Date.now(); done(429, { 'Retry-After': '1' }); return true; } });
  const s = make(); s.want([0]); s.start(); await until(() => s.isReady(0, 0)); assert.ok(Date.now() - first >= 950);
});
test('an address that ran out is asked for again', async t => {
  let expired = 0; const { make } = await setup(t, {}, { hook: async (req, res, stats, done) => { if (/=0-35$/.test(req.headers.range) || expired) return false; expired = 1; done(403); return true; } });
  const s = make(); s.want([0]); s.start(); await until(() => s.isReady(0, 0)); assert.equal(expired, 1);
});
test('a redirect to a host that is not on the list is refused', async t => {
  const { make } = await setup(t, {}, { hook: async (req, res, stats, done) => { done(302, { Location: 'http://localhost:1/x' }); return true; } });
  const s = make(); s.want([0]); s.start(); await until(() => s.state().reasonCode === 'server_refused'); assert.equal(s.state().mode, null);
});
test('restart: finished files are there without the network; a half-written one is not', async t => {
  const { make, cacheDir, srv } = await setup(t), s = make(); s.want([0]); s.start(); await until(() => s.isReady(0, 0)); s.stop();
  const d = readdirSync(cacheDir)[0], half = readdirSync(join(cacheDir, d))[0] + '.part'; writeFileSync(join(cacheDir, d, half), 'x'); const before = srv.stats.requests;
  const again = make(); assert.ok(again.isReady(0, 0)); assert.equal(srv.stats.requests, before); assert.ok(!existsSync(join(cacheDir, d, half)));
});
test('a changed list with a complete old set deletes nothing: the old list still finds every file', async t => {
  const { make, cacheDir, index } = await setup(t), old = make({ limit: 1e12 }); old.start('full'); await until(() => old.complete()); old.stop(); await old.idle();
  const files = () => readdirSync(cacheDir, { recursive: true }).filter(f => /[0-9a-f]{32}/.test(f)).sort(), before = files(); assert.equal(before.length, 6);
  // The new list has one pack, and one of its files is new. Its limit is smaller than what the old set takes.
  const data = pack([['a.dds', randomBytes(400)]]), head = data.subarray(0, 36), table = data.subarray(head.readUInt32LE(12)), row = index.packs[1];
  const next = readIndex(writeIndex({ tag: 'made-up.2', packs: [{ name: 'akilleez_hd_next_01.tre', bytes: data.length, priority: 60, head, table, checks: digest(data.subarray(36, 436)), deps: Buffer.alloc(0) },
    { name: row.name, bytes: row.bytes, priority: 61, head: row.head, table: row.table, checks: row.checks, deps: Buffer.alloc(0) }] }));
  const now = createHdStream({ index: next, cacheDir, limit: 100000, freeBytes: () => 1e12 });
  assert.deepEqual(files(), before); assert.equal(now.complete(), false); assert.ok(now.isReady(1, 1), 'a file both lists name is used');
  const { cacheBytes, otherFiles, otherBytes } = now.size(); assert.deepEqual([cacheBytes, otherFiles, otherBytes], [70900, 4, 405200]);
  const back = make({ limit: 1e12 }); assert.ok(back.complete()); assert.equal(back.size().otherFiles, 0);
});
test('broken files of this list are deleted, files and half files of another list are not', async t => {
  const { make, cacheDir } = await setup(t), s = make(); s.start('full'); await until(() => s.complete()); s.stop(); await s.idle();
  const d = readdirSync(cacheDir)[0], cut = join(cacheDir, d, readdirSync(join(cacheDir, d))[0]), other = join(cacheDir, d, 'f'.repeat(32)); writeFileSync(cut, 'cut'); writeFileSync(other, 'other'); writeFileSync(other + '.part', 'half');
  const again = make(); assert.equal(existsSync(cut), false); assert.equal(again.complete(), false); assert.ok(existsSync(other) && existsSync(other + '.part')); assert.equal(again.size().otherBytes, 9);
});
test('the limit stops new files while running and trims the oldest at the next start', async t => {
  const { make, cacheDir, index } = await setup(t), s = make({ limit: 350000 }); s.want([2]); s.start(); await until(() => s.isReady(0, 2));
  s.want([0]); await until(() => s.state().reasonCode === 'disk_full'); assert.ok(s.isReady(0, 2));
  const h = index.packs[0].checks.toString('hex', 32, 48); utimesSync(join(cacheDir, h.slice(0, 2), h), 1, 1);
  const again = make({ limit: 200000 }); assert.equal(again.isReady(0, 2), false); assert.equal(again.state().cacheBytes, 0);
});
test('full: every file arrives, and stop keeps what is there', async t => {
  const { make, made } = await setup(t, { big: true }), s = make(); s.start('full'); await until(() => s.state().state === 'ready' && s.state().filesDone === 7);
  assert.equal(s.size().fullLeft, 0); assert.deepEqual((await s.read(0, 0, 36)).bytes.toString('latin1', 0, 4), 'EERT'); s.stop(); assert.ok(s.isReady(0, 4));
});
test('a wrong or cut index is refused', async t => {
  const { index } = await setup(t); assert.throws(() => readIndex(Buffer.from('nonsense nonsense'))); assert.equal(index.packs.length, 2);
});
test('a pack built on this computer: never downloaded, checked, and what needs it waits for it', async t => {
  const { make, dir, index, srv, made } = await setup(t), name = index.packs[0].name; index.packs[1].needs.set(0, [1]); index.recipes.push({ name: 'akilleez_hd_test_01.recipe', bytes: 100, builds: 0, head: Buffer.alloc(36), checks: Buffer.alloc(16) }); const s = make(); s.want([1 << 20]); s.start();
  await until(() => s.state().filesDone === 0 && !s.state().filesWaiting && s.state().bytesDone === 900); assert.equal(s.isReady(1, 0), false);
  const bad = readFileSync(join(dir, name)), at = index.packs[0].files[1].offset; bad[at] ^= 1; writeFileSync(join(dir, 'bad.tre'), bad);
  assert.equal(await s.addLocal(name, join(dir, 'bad.tre')), 3); assert.equal(s.isReady(1, 0), false);
  assert.equal(await s.addLocal(name, join(dir, name)), 4); assert.ok(s.isReady(1, 0)); assert.ok((await s.read(0, at, at + 200)).bytes.equals(made[0][1][1]));
  assert.equal(s.size().fullLeft, 70100); await assert.rejects(s.addLocal(index.packs[1].name, join(dir, name))); assert.equal(srv.stats.requests, 2);
});
test('colour comes before relief, unless a model waits for the relief', async t => {
  const { make, index } = await setup(t), f = index.packs[0].files; f[0].name = 'a_n.dds'; f[2].name = 'c_n.dds'; index.packs[1].needs.set(0, [2]); const s = make({ parallel: 1 });
  s.want([0, 1, 3, 1 << 20]); s.start(); await until(() => !s.state().filesWaiting); const o = s.completed(0).files; assert.equal(o.at(-1), 0); assert.ok(o.indexOf(1) < o.indexOf(0) && o.indexOf(3) < o.indexOf(0));
});
test('small files are read from disk once, byte for byte', async t => {
  const { dir, made, make, cacheDir, index } = await setup(t), s = make();
  s.want([0, 1, 2, 3, 1 << 20]); s.start(); await until(() => s.completed(0).serial === 6); s.stop();
  for (const [p, name] of ['akilleez_hd_test_01.tre', 'akilleez_hd_test_02.tre'].entries()) {
    const want = readFileSync(join(dir, name)), got = async () => (await s.read(p, 0, want.length)).bytes;
    assert.ok((await got()).equals(want)); assert.ok((await got()).equals(want));
  }
  const at = f => { const h = index.packs[0].checks.toString('hex', f * 16, f * 16 + 16); return join(cacheDir, h.slice(0, 2), h); };
  const small = index.packs[0].files[1], part = async () => (await s.read(0, small.offset + 10, small.offset + 150)).bytes;
  rmSync(at(1)); assert.ok((await part()).equals(made[0][1][1].subarray(10, 150)));   // from memory
  rmSync(at(0)); await assert.rejects(s.read(0, 36, 100036));                         // a large file is still opened every time
});
test('a small file that is too short on disk is refused, also the second time', async t => {
  const { make, cacheDir, index } = await setup(t), s = make(); s.want([1]); s.start(); await until(() => s.isReady(0, 1)); s.stop();
  const h = index.packs[0].checks.toString('hex', 16, 32), e = index.packs[0].files[1]; writeFileSync(join(cacheDir, h.slice(0, 2), h), Buffer.alloc(50));
  for (let i = 0; i < 2; i++) await assert.rejects(s.read(0, e.offset, e.offset + e.stored), /short/);
});

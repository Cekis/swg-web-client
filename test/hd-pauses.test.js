// The gateway's thread carries the running game's network traffic. With a disk that takes 60 ms per write or flush, the
// download, the built packs and the reads of HD files must not hold it up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SLOW = 60, hold = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SLOW), later = () => new Promise(f => setTimeout(f, SLOW)), real = { ...fs }, soon = { ...fs.promises };
let slow = false, run = 0, worst = 0;
for (const n of ['writeFileSync', 'writeSync', 'fsyncSync', 'readSync']) fs[n] = (...a) => { if (slow) { hold(); worst = Math.max(worst, run += SLOW); } return real[n](...a); };
for (const n of ['writeFile']) fs.promises[n] = async (...a) => { if (slow) await later(); return soon[n](...a); };
syncBuiltinESMExports();
const { createHdStream } = await import('../lib/hd-stream.js'), { createHd } = await import('../lib/hd-setup.js'), { digest, readIndex, writeIndex } = await import('../lib/hd-index.js'), { serve } = await import('./hd-range-server.mjs');

// How long the disk held up this thread in one go, at most. Counted at the calls, so a busy computer changes nothing.
async function longest(work) {
  worst = run = 0; slow = true;
  const timer = setInterval(() => { run = 0; }, 1);   // something else got its turn
  try { await work(); } finally { slow = false; clearInterval(timer); }
  return worst;
}
const NAME = 'akilleez_hd_test_01.tre';
function release(t) {
  const d = fs.mkdtempSync(join(tmpdir(), 'hdpause-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); fs.mkdirSync(join(d, 'rel'));
  const files = Array.from({ length: 12 }, (_, i) => ['texture/' + String.fromCharCode(97 + i) + '.dds', randomBytes(20000)]), toc = Buffer.alloc(24 * 12), head = Buffer.alloc(36), names = Buffer.from(files.map(f => f[0] + '\0').join(''));
  let at = 36, n = 0; files.forEach(([name, b], i) => { [i, b.length, at, 0, 0, n].forEach((v, j) => toc.writeUInt32LE(v, i * 24 + j * 4)); at += b.length; n += name.length + 1; });
  head.write('EERT4000', 'latin1'); [12, at, 0, toc.length, 0, names.length, names.length].forEach((v, j) => head.writeUInt32LE(v, 8 + j * 4));
  const data = Buffer.concat([head, ...files.map(f => f[1]), toc, names]); fs.writeFileSync(join(d, 'rel', NAME), data);
  return { d, data, index: readIndex(writeIndex({ tag: 'x.1', packs: [{ name: NAME, bytes: data.length, priority: 60, head, table: data.subarray(at), checks: Buffer.concat(files.map(f => digest(f[1]))), deps: Buffer.alloc(0) }] })) };
}

test('a download to a slow disk, and reading it back, never hold up the gateway', async t => {
  const { d, data, index } = release(t), host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); t.after(() => host.close());
  const s = createHdStream({ index, cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: () => 1e12 });
  const load = await longest(async () => { s.start('full'); while (!s.complete()) { assert.equal(s.state().reasonCode, undefined); await new Promise(f => setTimeout(f, 5)); } });
  assert.ok(load === 0, 'the download held up the gateway for ' + load + ' ms');
  let got; const back = await longest(async () => { got = await s.read(0, 0, data.length); });
  assert.ok(got.bytes.equals(data)); assert.ok(back === 0, 'reading held up the gateway for ' + back + ' ms');
});

test('taking files from a pack that is already on this computer does not hold up the gateway', async t => {
  const { d, data, index } = release(t), asked = [], s = createHdStream({ index, cacheDir: join(d, 'cache'), fetcher: async url => { asked.push(url); throw Error('not asked'); }, freeBytes: () => 1e12 });
  const held = await longest(async () => { s.start('full', [join(d, 'rel', NAME)]); await s.idle(); });
  assert.ok(s.complete()); assert.deepEqual(asked, []); assert.ok(held === 0, 'the copy held up the gateway for ' + held + ' ms'); assert.ok((await s.read(0, 0, data.length)).bytes.equals(data));
});

test('stopping while a file is written: nothing is counted twice, and the rest is fetched again', async t => {
  const { d, data, index } = release(t), host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); t.after(() => host.close());
  const make = () => createHdStream({ index, cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: () => 1e12 }), s = make();
  slow = true;
  try { for (let i = 0; i < 4; i++) { s.start('full'); await new Promise(f => setTimeout(f, SLOW * 1.5)); s.stop(); s.start('full'); s.stop(); } await s.idle(); } finally { slow = false; }
  const now = s.progress(), again = make().progress(); assert.ok(now.bytesDone > 0 && now.bytesDone < 240000, now.bytesDone + ' bytes'); assert.equal(again.bytesDone, now.bytesDone); assert.equal(now.bytesDone + now.bytesLeft, 240000);
  s.start('full'); while (!s.complete()) await new Promise(f => setTimeout(f, 5));
  assert.deepEqual([s.progress().bytesDone, s.progress().bytesLeft, s.state().filesDone], [240000, 0, 12]); assert.ok((await s.read(0, 0, data.length)).bytes.equals(data));
  assert.equal(fs.readdirSync(join(d, 'cache'), { recursive: true }).filter(f => f.endsWith('.part')).length, 0);
});

test('asking for the progress stays quick after a download that came in very many small pieces', async t => {
  const { d, data, index } = release(t), clock = Date.now; t.after(() => { Date.now = clock; });
  const start = clock(); Date.now = () => start;
  const fetcher = async (url, { headers }) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(headers.Range).map(Number), part = data.subarray(a, b + 1);
    return { status: 206, headers: new Headers({ 'content-range': `bytes ${a}-${b}/${data.length}` }), arrayBuffer: async () => part, body: (async function* () { for (let i = 0; i < part.length; i++) yield part.subarray(i, i + 1); })() };
  };
  const s = createHdStream({ index, cacheDir: join(d, 'cache'), base: 'http://127.0.0.1/', trustedHosts: new Set(['127.0.0.1']), allowHttp: true, fetcher, freeBytes: () => 1e12 });
  s.start('full'); while (!s.complete()) await new Promise(f => setTimeout(f, 5));
  assert.equal(s.state().bytesPerSecond, 48000);   // 240,000 bytes in the last 5 seconds
  Date.now = () => start + 6000;
  const cpu = process.cpuUsage(); assert.equal(s.state().bytesPerSecond, 0);
  const used = process.cpuUsage(cpu).user / 1000; assert.ok(used < 200, 'one question took ' + Math.round(used) + ' ms');
});

test('a built pack: downloading its recipe, building it and storing its files do not hold up the gateway', async t => {
  const { recipeBytes, tre } = await import('./hd-recipe-fixture.mjs'), { readTable } = await import('../lib/hd-index.js');
  const d = fs.mkdtempSync(join(tmpdir(), 'hdpause-')), game = join(d, 'game'); t.after(() => fs.rmSync(d, { recursive: true, force: true })); for (const x of ['rel', 'game', 'list']) fs.mkdirSync(join(d, x));
  const originals = Array.from({ length: 8 }, (_, i) => ['mesh/' + i + '.msh', randomBytes(900)]); tre(join(game, 'stock.tre'), originals);
  const { recipe, archive } = recipeBytes(originals.map(([n, src], i) => { const own = randomBytes(700000); return { path: 'appearance/' + i + '.msh', src: [[n, src]], ops: [[0, 0, 0, 900], [1, own.length]], own, data: Buffer.concat([src, own]) }; }), { name: NAME, pack: 'test' });
  const head = archive.subarray(0, 36), table = archive.subarray(head.readUInt32LE(12), archive.length - 16 * 8), { files } = readTable(head, table, archive.length), file = NAME.replace('.tre', '.recipe'), size = 4 * 1024 * 1024;
  fs.writeFileSync(join(d, 'rel', file), recipe); fs.writeFileSync(join(d, 'list/list-recipes.bin'), writeIndex({ tag: 'x.1', recipes: { tag: 'x.1', files: [{ name: file, bytes: recipe.length, head: recipe.subarray(0, 36), checks: Buffer.concat([digest(recipe.subarray(0, size)), digest(recipe.subarray(size))]) }] },
    packs: [{ name: NAME, bytes: archive.length, priority: 60, head, table, checks: Buffer.concat(files.map(f => digest(archive.subarray(f.offset, f.offset + f.stored)))), deps: Buffer.alloc(0) }] }));
  const host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); t.after(() => host.close());
  const { hdStream } = createHd({ dir: join(d, 'list'), cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: () => 1e12 });
  hdStream.choice('on'); hdStream.prepare(game);
  const held = await longest(async () => { hdStream.start('full'); for (let i = 0; i < 2000 && !hdStream.complete(); i++) await new Promise(f => setTimeout(f, 5)); });
  assert.ok(hdStream.complete()); assert.equal(hdStream.leftOut(), 0); assert.ok(held === 0, 'the pack held up the gateway for ' + held + ' ms');
});

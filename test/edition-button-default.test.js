// Changing between Classic and HD while playing is off unless SWG_EDITION_BUTTON=1. Asked of server.js itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK = 'akilleez_hd_test_01.tre', server = fileURLToPath(new URL('../server.js', import.meta.url));
function tre(name, data) {
  const names = Buffer.from(name + '\0'), toc = Buffer.alloc(24), head = Buffer.alloc(36);
  [0, data.length, 36, 0, 0, 0].forEach((v, j) => toc.writeUInt32LE(v, j * 4));
  head.write('EERT4000', 'latin1'); [1, 36 + data.length, 0, 24, 0, names.length, names.length].forEach((v, j) => head.writeUInt32LE(v, 8 + j * 4));
  return Buffer.concat([head, data, toc, names]);
}
async function freePort() {
  const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening');
  const { port } = s.address(); s.close(); await once(s, 'close'); return port;
}
async function config(t, value) {
  const d = mkdtempSync(join(tmpdir(), 'edition-default-'));
  for (const x of ['game', 'app']) mkdirSync(join(d, x));
  const packs = [['stock.tre', 'stock', 1, tre('a.dds', Buffer.from('original'))], [PACK, 'hd', 60, tre('a.dds', randomBytes(4000))]];
  for (const [name, , , b] of packs) writeFileSync(join(d, 'game', name), b);
  writeFileSync(join(d, 'game/client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n');
  writeFileSync(join(d, 'app/indices.json'), JSON.stringify(packs.map(([name, role, priority, b]) => ({ name, role, priority, bytes: b.length, head: 36, sha256: createHash('sha256').update(b.subarray(0, 36)).digest('hex') }))));
  for (const x of ['SwgClient.mjs', 'SwgClient.wasm']) writeFileSync(join(d, 'app', x), '');
  const port = await freePort(), env = { ...process.env, SWG_WEB_PORT: String(port), SWG_CLIENT: join(d, 'game'), SWG_HD_STREAM: '0', SWG_NATIVE_ID_KEY: join(d, 'key'), SWG_NATIVE_PERF_DIR: join(d, 'perf') };
  delete env.SWG_EDITION_BUTTON; if (value !== undefined) env.SWG_EDITION_BUTTON = value;
  const child = spawn(process.execPath, [server, '--native-app', join(d, 'app')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit'); } rmSync(d, { recursive: true, force: true }); });
  for await (const text of child.stdout) if (String(text).includes('Ctrl+C')) break;
  return (await fetch(`http://127.0.0.1:${port}/native/config.json`)).json();
}

test('off by default, and with 0', async t => {
  for (const value of [undefined, '0', '']) {
    const c = await config(t, value);
    assert.equal(c.edition, 'source'); assert.ok(!c.cfgs.includes('edition_live.cfg'), `value ${value}`); assert.equal(c.beginClassic, undefined);
  }
});
test('SWG_EDITION_BUTTON=1 turns it on', async t => {
  const c = await config(t, '1');
  assert.ok(c.cfgs.includes('edition_live.cfg')); assert.equal(c.beginClassic, true);
});

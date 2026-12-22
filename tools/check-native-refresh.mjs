// Opt-in headless browser test. A tiny Memory64 module and generated assets
// exercise the real gateway and page boot code, without player files.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createNativeApp } from '../lib/native-app.js';
import { controller } from './native-browser.mjs';
import { fixture, both } from './native-environment-fixture.mjs';
import { environmentProfiles } from '../lib/native-environment.js';
import { stageArtwork, clearArtwork } from './native-artwork.mjs';

const [, , flag, executable] = process.argv;
if (flag !== '--chromium' || !executable || !isAbsolute(executable) || process.argv.length !== 4)
  throw Error('Supply --chromium and an absolute path to Chromium.');

const tmp = await realpath(await mkdtemp(join(tmpdir(), 'native-art-test-')));
const app = join(tmp, 'app'), folder = join(tmp, 'game'), from = join(tmp, 'source');
const state = { edition: 'hd', ready: true, folder };
let route, browser, send, cleanupPromise, escalate, exitSignal;
const isAlive = () => browser?.pid && browser.exitCode === null && browser.signalCode === null;
const sendBrowserSignal = (sig, fallback) => {
  if (process.platform !== 'win32' && browser?.pid) {
    try { process.kill(-browser.pid, sig); return; } catch {}
  }
  try { fallback(); } catch {}
};
function cleanup(immediate = false, forceKill = false) {
  if (immediate) escalate?.(forceKill);
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    try {
      if (isAlive()) {
        const closed = once(browser, 'exit').catch(() => {});
        let killTimer;
        let termTimer;
        escalate = (killNow = false) => {
          if (termTimer) { clearTimeout(termTimer); termTimer = null; }
          if (!isAlive()) return;
          if (killNow) {
            if (killTimer) { clearTimeout(killTimer); killTimer = null; }
            sendBrowserSignal('SIGKILL', () => browser.kill('SIGKILL'));
            return;
          }
          sendBrowserSignal('SIGTERM', () => browser.kill('SIGTERM'));
          if (!killTimer) {
            killTimer = setTimeout(() => { if (isAlive()) sendBrowserSignal('SIGKILL', () => browser.kill('SIGKILL')); }, 2000);
            killTimer.unref?.();
          }
        };
        termTimer = immediate ? (escalate(forceKill), null) : setTimeout(() => escalate(false), 5000);
        try {
          if (!immediate && send) await send('Browser.close').catch(() => {});
          await closed;
        } finally {
          clearTimeout(termTimer);
          clearTimeout(killTimer);
          escalate = undefined;
        }
      }
      if (process.platform !== 'win32' && browser?.pid) {
        try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
      }
    } finally {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
    }
  })();
  return cleanupPromise;
}
const onSignal = signal => {
  const first = !exitSignal;
  if (first) exitSignal = signal;
  cleanup(true, !first).catch(() => {}).finally(() => process.exit(exitSignal === 'SIGINT' ? 130 : 143));
};
const onExit = () => {
  if (process.platform !== 'win32' && browser?.pid) {
    try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
  }
};
const settings = [];
const server = createServer(async (req, res) => {
  const path = req.url?.split('?')[0] ?? '';
  if (/^\/native\/(terrain|materials)\.cfg$/.test(path)) settings.push(path);
  try { if (!await route(req, res)) res.writeHead(404).end(); }
  catch { res.destroy(); }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, onSignal);
process.on('exit', onExit);

async function publish(value) {
  const dds = Buffer.alloc(132);
  dds.write('DDS ');
  for (const [o, n] of [[4, 124], [12, 1], [16, 1], [76, 32], [128, value]]) dds.writeUInt32LE(n, o);
  const msh = Buffer.alloc(64);
  msh.write('FORM'); msh.writeUInt32BE(msh.length - 8, 4); msh.write('MESH', 8);
  msh[63] = value + 1;
  await writeFile(join(from, 'texture', 'sample.dds'), dds);
  await writeFile(join(from, 'appearance', 'sample.msh'), msh);
  stageArtwork({ app, from });
}

function isTransientContextError(error) {
  const msg = typeof error?.message === 'string' ? error.message.toLowerCase() : '';
  const idx = msg.indexOf('context');
  return idx !== -1 && (msg.includes('destroyed', idx + 7) || msg.includes('found', idx + 7));
}

async function open(graphics = false) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = (cmd, args) => send(cmd, args, sessionId);
  async function evaluate(expression) {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  let last = 0;
  async function check(expected) {
    const deadline = Date.now() + 15_000;
    for (let i = 0; i < 200 && Date.now() < deadline; i++) {
      await wait(50);
      const value = await evaluate('globalThis.probe ? probe().then(data => [performance.timeOrigin, data]) : null')
        .catch(error => { if (!isTransientContextError(error)) throw error; });
      if (!value || value[0] === last) continue;
      assert.deepEqual(value[1], expected);
      last = value[0];
      return;
    }
    const statusText = String(await evaluate('document.querySelector("#status")?.textContent').catch(() => '') ?? '')
      .slice(0, 512)
      .replace(/(?:\x1b\]|\x9d)[^\x07\x1b\x9c\x9d]*(?:\x07|\x1b\\|\x9c)/g, '')
      .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b[@-Z\\-_]/g, '')
      .replace(/[\x00-\x1f\x7f-\x9f]/g, '');
    throw Error('Browser boot timed out. ' + statusText);
  }
  await call('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/native/' + (graphics ? '#graphics' : '') });
  async function choose(id, wanted, width, height) {
    const hd = state.edition === 'hd';
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const openDeadline = Date.now() + 15_000;
    for (let i = 0; i < 200 && Date.now() < openDeadline; i++) {
      const open = await evaluate("document.querySelector('#graphics')?.open")
        .catch(error => { if (!isTransientContextError(error)) throw error; });
      if (open) break;
      await wait(50);
    }
    assert.deepEqual(await evaluate(`(() => {
      const dialog = document.querySelector('#graphics');
      return [dialog.open, document.activeElement?.id, dialog.clientWidth >= dialog.scrollWidth,
        dialog.getBoundingClientRect().height <= innerHeight,
        ...[...dialog.querySelectorAll('button')].map(b => b.disabled)];
    })()`), [true, 'terrain-current', true, true, false, !hd, !hd]);
    if (id === 'escape') {
      for (const type of ['keyDown', 'keyUp'])
        await call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    } else {
      const point = await evaluate(`(() => {
        const button = document.getElementById(${JSON.stringify(id)});
        button.scrollIntoView({ block: 'center' });
        const r = button.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      for (const type of ['mousePressed', 'mouseReleased'])
        await call('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
    await check([0, null, null]);
    assert.deepEqual(await evaluate('globalThis.launch'), [wanted ? '@hd_environment.cfg' : null, wanted]);
    assert.equal(await evaluate("document.querySelector('#graphics').open"), false);
  }
  return { check, choose, read: () => evaluate('probe()'), reload: () => call('Page.reload', {}) };
}

try {
  for (const path of [app, folder, join(from, 'texture'), join(from, 'appearance')])
    await mkdir(path, { recursive: true });
  const archive = Buffer.alloc(64);
  await writeFile(join(folder, 'stock.tre'), archive);
  await writeFile(join(folder, 'client.cfg'), '[SharedFile]\nsearchTree_00_0=stock.tre\n');
  await writeFile(join(folder, 'hd.tre'), archive);
  const pins = JSON.stringify(['stock', 'hd'].map((role, priority) => ({
    name: role + '.tre', bytes: archive.length, head: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'), priority, role,
  })));
  const wasm = fixture(7, both());
  const { terrain, materials } = environmentProfiles(wasm);
  assert.ok(terrain && materials && materials !== terrain);
  await writeFile(join(app, 'SwgClient.wasm'), wasm);
  await writeFile(join(app, 'SwgClient.mjs'), `
    export default async () => {
      const memory = new WebAssembly.Memory({ initial: 1n, maximum: 8n, shared: true, address: 'i64' });
      await WebAssembly.instantiateStreaming(fetch('/native/SwgClient.wasm'), { env: { memory } });
      const heap = new Uint8Array(memory.buffer), files = new Map(), staged = new Map();
      const string = ptr => {
        const i = Number(ptr);
        return new TextDecoder().decode(heap.slice(i, heap.indexOf(0, i)));
      };
      async function read(name, offset) {
        if (!files.has(name)) return null;
        const r = await fetch('/native/archive/' + files.get(name), {
          headers: { 'X-SWG-Archive': 'range-v1', Range: 'bytes=' + offset + '-' + offset },
        });
        if (r.status !== 206) throw Error('Bad range status ' + r.status);
        return new Uint8Array(await r.arrayBuffer())[0];
      }
      return {
        FS: { mkdir() {}, writeFile(k, v) { staged.set(k, v); }, readFile(k) { return staged.get(k); }, chdir() {} },
        HEAPU8: heap,
        _malloc: () => 256n, _free() {}, _swg_archive_count: () => files.size,
        _swg_archive_add(n, id) { files.set(string(n), string(id)); return 1; },
        _swg_archive_seal: () => files.size,
        callMain(args) {
          const cfg = staged.get('/swg/hd_environment.cfg');
          globalThis.launch = [args.includes('@hd_environment.cfg') ? args.at(-1) : null,
            cfg ? new TextDecoder().decode(cfg) : null];
          globalThis.probe = () => Promise.all([read('stock.tre', 0),
            read('texture/sample.dds', 128), read('appearance/sample.msh', 63)]);
        },
      };
    };
  `);
  route = createNativeApp({ appDir: app, game: { status: async () => state }, pins });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = spawn(executable, ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + join(tmp, 'browser'),
    '--mute-audio', '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-crash-reporter', '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  send = controller(browser);
  console.log((await send('Browser.getVersion')).product);
  const stock = [0, null, null];
  const tab = await open();
  await tab.check(stock);
  await publish(70);
  await tab.reload();
  await tab.check([0, 70, 71]);
  const retained = await open();
  await retained.check([0, 70, 71]);
  await publish(80);
  await tab.reload();
  await tab.check([0, 80, 81]);
  assert.deepEqual(await retained.read(), [0, 70, 71]);
  clearArtwork({ app });
  await tab.reload();
  await tab.check(stock);
  assert.deepEqual(await retained.read(), [0, 70, 71]);
  await publish(90);
  state.edition = 'historical';
  await tab.reload();
  await tab.check(stock);
  assert.deepEqual(settings, []);
  console.log('PASS one gateway, two tabs, four refreshes, retained ranges, rollback and Historical');
  clearArtwork({ app });
  const chooser = await open(true);
  await chooser.choose('terrain-current', null, 390, 844);
  assert.deepEqual(settings, []);
  state.edition = 'hd';
  await chooser.reload();
  await chooser.choose('materials-hd', materials, 568, 320);
  await chooser.reload();
  await chooser.choose('terrain-hd', terrain, 3840, 2160);
  await chooser.reload();
  await chooser.choose('escape', null, 320, 568);
  await chooser.reload();
  await chooser.choose('terrain-current', null, 1024, 768);
  assert.deepEqual(settings, ['/native/terrain.cfg', '/native/materials.cfg', ...Array(3).fill('/native/terrain.cfg')]);
  console.log('PASS installed, Escape, Historical, terrain and material launches across five viewport sizes');
} finally {
  try { await cleanup(); }
  finally { for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, onSignal); process.off('exit', onExit); }
}

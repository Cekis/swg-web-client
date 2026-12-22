// Opt-in browser regression. No game installation, native binary, or player data.
import assert from 'node:assert/strict';
import { controller } from './native-browser.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createNativeApp } from '../lib/native-app.js';

const [, , flag, executable] = process.argv;
if (flag !== '--chromium' || !executable || !isAbsolute(executable) || process.argv.length !== 4)
  throw Error('Supply --chromium and the absolute path to a headless Chromium executable.');

const tmp = await realpath(await mkdtemp(join(tmpdir(), 'native-viewport-')));
const appDir = join(tmp, 'app'), folder = join(tmp, 'empty');
const game = { status: async () => ({ ready: true, edition: 'historical', folder }) };
let browser, send, route, cleanupPromise, escalate, exitSignal;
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
  process.once(signal, onSignal);
  const first = !exitSignal;
  if (first) exitSignal = signal;
  cleanup(true, !first).catch(() => {}).finally(() => process.exit(exitSignal === 'SIGINT' ? 130 : 143));
};
const onExit = () => {
  if (process.platform !== 'win32' && browser?.pid) {
    try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
  }
};
const server = createServer(async (req, res) => {
  if (req.url?.split('?')[0] === '/favicon.ico') return res.writeHead(204).end();
  try {
    if (!await route(req, res)) res.writeHead(404).end();
  } catch { res.destroy(); }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, onSignal);
process.on('exit', onExit);

function isTransientContextError(error) {
  const msg = typeof error?.message === 'string' ? error.message.toLowerCase() : '';
  const idx = msg.indexOf('context');
  return idx !== -1 && (msg.includes('destroyed', idx + 7) || msg.includes('found', idx + 7));
}

async function check(present, dpr) {
  route = createNativeApp({ appDir, game, present });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const call = (cmd, args) => send(cmd, args, sessionId);
  const evaluate = async expression => {
    const reply = await call('Runtime.evaluate', { expression, returnByValue: true });
    assert.ok(!reply.exceptionDetails, reply.exceptionDetails?.text);
    return reply.result.value;
  };
  async function until(expression) {
    const deadline = Date.now() + 15_000;
    for (let i = 0; i < 100 && Date.now() < deadline; i++) {
      const ready = await evaluate(expression)
        .catch(error => { if (!isTransientContextError(error)) throw error; return false; });
      if (ready) return;
      await wait(50);
    }
    throw Error('No response to ' + expression);
  }
  const width = 3840 / dpr, height = 2160 / dpr;
  const resize = (w, h) => call('Emulation.setDeviceMetricsOverride',
    { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
  async function verify(active, w = width, h = height) {
    const size = await evaluate('window.measure()');
    assert.deepEqual(size.viewport, [w, h, dpr]);
    assert.deepEqual(size.scroll, [0, 0, 0, 0]);
    assert.equal(size.draw, 0);
    assert.equal(size.canvas[1] + size.status, h);
    if (active) {
      assert.deepEqual(size.canvas, [w, h]);
      assert.equal(size.focus, 'canvas');
      assert.ok(size.hits);
    } else assert.ok(size.status > 0);
  }
  await resize(width, height);
  await call('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/native/' });
  await until('typeof window.startTest === "function"');
  await verify(false);
  await evaluate('window.startTest()');
  await until('window.started');
  assert.equal(await evaluate('window.bound'), present);
  const read = () => evaluate('window.__swgScreenSnapshot()');
  assert.equal(await read(), null);
  await evaluate('window.attachScreen()');
  if (present === 'draw') {
    assert.deepEqual(await read(), { id: 2, shown: 8, failed: 0, active: true, width: 3840, height: 2160, displayMs: 14 });
    await evaluate('window.nextFrame()');
    assert.equal((await read()).shown, 9);
  } else assert.equal(await read(), null);
  await verify(true);
  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 40, y: 40, deltaX: 0, deltaY: 600 });
  for (const type of ['rawKeyDown', 'keyUp'])
    await call('Input.dispatchKeyEvent', { type, key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 });
  await wait(400);
  await verify(true);
  await resize(width - 128, height - 72);
  await verify(true, width - 128, height - 72);
  await resize(width, height);
  await verify(true);
  await evaluate('window.finish(0)');
  await verify(false);
  await send('Target.closeTarget', { targetId });
  console.log('PASS', present, width, height, 'DPR', dpr);
}

try {
  await mkdir(folder);
  await mkdir(appDir);
  // Pause at module load to inspect the launch message. Never draw a frame.
  await writeFile(join(appDir, 'SwgClient.mjs'), `
    window.measure = () => {
      const canvas = document.getElementById('canvas'), root = document.scrollingElement;
      return {
        viewport: [innerWidth, innerHeight, devicePixelRatio],
        scroll: [scrollX, scrollY, root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight],
        canvas: [canvas.clientWidth, canvas.clientHeight],
        status: document.getElementById('status').offsetHeight, draw: document.getElementById('draw').offsetHeight,
        focus: document.activeElement.id,
        hits: [1, innerWidth-1].every(x => [1, innerHeight-1].every(y => document.elementFromPoint(x,y) === canvas))
      };
    };
    await new Promise(resolve => { window.startTest = resolve; });
    export default async options => {
      window.bound = options.canvas.id;
      window.finish = options.onExit;
      const instance = { FS: { mkdir() {}, chdir() {} }, callMain() { window.started = true; } };
      // Simulate late attachment and an update. Keep this fixture live until the tab closes.
      window.attachScreen = () => {
        instance.swgScreen = { id: 2, shown: 8, failed: 0, active: true, width: 3840, height: 2160,
          displayMs: 13.6, error: 'private test detail', detach() {} };
      };
      window.nextFrame = () => { instance.swgScreen.shown++; };
      return instance;
    };
  `);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = spawn(executable, ['--headless', '--remote-debugging-pipe', '--user-data-dir=' + join(tmp, 'browser'),
    '--mute-audio', '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-crash-reporter', '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  send = controller(browser);
  console.log((await send('Browser.getVersion')).product);
  for (const dpr of [1, 1.25, 1.5, 2])
    for (const present of ['canvas', 'draw']) await check(present, dpr);
} finally {
  try { await cleanup(); }
  finally { for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, onSignal); process.off('exit', onExit); }
}

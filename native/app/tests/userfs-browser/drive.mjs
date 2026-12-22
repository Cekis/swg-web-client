// drive.mjs (P12 worker): persist_probe across real page reloads in headless Chromium (guarded launcher).
import {chromium} from '${SWG_LAB}/evidence/cekis-web/node_modules/playwright-core/index.mjs';
import {createServer} from 'node:http';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
const D = join(dirname(new URL(import.meta.url).pathname), 'out');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm'};
const srv = createServer((q, r) => {
  const name = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
  if (!/^[a-z_]+\.(html|js|wasm)$/.test(name)) { r.writeHead(404); return r.end(); }
  try {
    const body = readFileSync(join(D, name));
    r.writeHead(200, {'Content-Type': types[name.slice(name.lastIndexOf('.'))], 'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store'});
    r.end(body);
  } catch { r.writeHead(404); r.end(); }
}).listen(0, '127.0.0.1');
await new Promise(ok => srv.once('listening', ok));
const base = `http://127.0.0.1:${srv.address().port}/index.html`;
const rec = {steps: []};
let browser;
try {
  browser = await chromium.launch({headless: true, executablePath: '${HOME}/.local/bin/chromium-automation',
    env: {...process.env, CHROMIUM_AUTOMATION_GPU: '0'},
    args: ['--mute-audio', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--no-first-run',
      '--js-flags=--max-old-space-size=2048', '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1']});
  rec.browser = browser.version();
  const ctx = await browser.newContext({serviceWorkers: 'block', acceptDownloads: true});
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') rec.console = (rec.console || []).concat(m.text()).slice(-20); });
  const run = async (label, qs) => {
    await page.goto(base + '?' + qs);   // a new document each time: a page reload
    await page.waitForFunction(() => globalThis.__done, null, {timeout: 60000});
    const done = await page.evaluate(() => globalThis.__done);
    const probe = (done.out || []).map(l => l.startsWith('PROBE ') ? JSON.parse(l.slice(6)) : null).filter(Boolean)[0];
    rec.steps.push({label, qs, code: done.code, error: done.error, attach: done.attach, probe, written: done.written, list: done.list, stats: done.stats});
    return probe;
  };
  const ng1 = 'ng=' + encodeURIComponent('[NextGen]\nfolder=1\n'), ng2 = 'ng=' + encodeURIComponent('[NextGen]\nfolder=2\n');
  const fresh = await run('fresh read (empty store)', 'phase=read&' + ng1);
  const wrote = await run('write', 'phase=write&' + ng1);
  const back = await run('read after reload', 'phase=read&' + ng1);
  const changed = await run('read after the folder nextgen.cfg changed', 'phase=read&' + ng2);
  const again = await run('read again', 'phase=read&' + ng2);
  // The user gets a written screenshot out of the folder.
  const [dl] = await Promise.all([page.waitForEvent('download', {timeout: 10000}),
    page.evaluate(() => Module.SWGUSERFS.download('screenshots/screenShot0001.tga'))]);
  const dlPath = await dl.path();
  rec.download = {name: dl.suggestedFilename(), bytes: readFileSync(dlPath).toString()};
  const expect = {
    fresh: fresh?.options === -1 && fresh?.uis === '<missing>' && fresh?.nextgen === '[NextGen]|folder=1|',
    wrote: wrote?.ok === true && rec.steps[1].written.filter(p => p === 'screenshots/screenShot0001.tga').length === 1 && rec.steps[1].written.length === 4,
    back: back?.options === 1234 && back?.key === 'ClientGraphics.screenShotNumber' && back?.uis === 'ui-settings' &&
          back?.shot === 'TGA-BYTES' && back?.nextgen === '[NextGen]|client=1|' && rec.steps[2].attach.restored === 4,
    changed: changed?.nextgen === '[NextGen]|folder=2|' && changed?.options === 1234 && rec.steps[3].attach.skipped === 1,
    again: again?.nextgen === '[NextGen]|folder=2|' && again?.uis === 'ui-settings' && rec.steps[4].attach.skipped === 0,
    download: rec.download.name === 'screenShot0001.tga' && rec.download.bytes === 'TGA-BYTES',
  };
  rec.expect = expect;
  rec.ok = Object.values(expect).every(Boolean);
} catch (e) { rec.error = String(e.stack || e); rec.ok = false; }
finally { await browser?.close().catch(() => {}); srv.close(); }
writeFileSync(join(D, '..', 'result.json'), JSON.stringify(rec, null, 1));
console.log(JSON.stringify({ok: rec.ok, expect: rec.expect, error: rec.error}));
process.exit(rec.ok ? 0 : 1);

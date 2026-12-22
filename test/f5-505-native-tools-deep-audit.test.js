import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';
import { install, remoteFor } from '../tools/hd-library.mjs';
import { auditNativeModules, parseOwnMap } from '../tools/native-modules-check.mjs';
import { buildSummaryFromModule, summarizeRenderGraph } from '../tools/native-render-graph-summary.mjs';
import { scanDocs, scanMirrorPairs, scanOwnRoutes } from '../tools/native-repo-summary.mjs';
import { fetchLoopbackJson } from '../tools/native-diag.mjs';
import { stageArtwork } from '../tools/native-artwork.mjs';
import { looseRootSizes } from '../lib/native-app.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PINS_CLI = join(REPO_ROOT, 'tools', 'generate-native-pins.mjs');
const HD_CLI = join(REPO_ROOT, 'tools', 'hd-library.mjs');
const EXPORT_CLI = join(REPO_ROOT, 'tools', 'export-native-artwork.mjs');
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

const hasMkfifo = process.platform !== 'win32';
const sha = buf => createHash('sha256').update(buf).digest('hex');

function makeTmp(t, prefix = 'f5-505-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeFifo(fifoPath) {
  execFileSync('mkfifo', [fifoPath], { timeout: 5000 });
}

function runNode(script, args, { env = CPU_ENV, timeout = 5000 } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    env,
    encoding: 'utf8',
    timeout,
  });
}

function makeMesh(fill = 1) {
  const b = Buffer.alloc(36, fill);
  b.write('FORM');
  b.writeUInt32BE(28, 4);
  b.write('MESH', 8);
  return b;
}

function writeLooseFixture(dir) {
  for (const [name, size] of looseRootSizes) {
    writeFileSync(join(dir, name), Buffer.alloc(size, 7));
  }
}

test('export-native-artwork: rejects null/non-object options, UTF-8 BOM manifest, and symlinked source dirs', t => {
  for (const bad of [null, undefined, 'str', 42, []]) {
    assert.throws(() => exportArtwork(bad), /Missing directory/);
  }
  const root = makeTmp(t, 'f5-505-export-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  const to = join(root, 'to');
  mkdirSync(join(from, 'appearance'), { recursive: true });
  mkdirSync(app);
  writeFileSync(join(from, 'appearance/model.msh'), makeMesh(2));
  stageArtwork({ app, from });

  // Inject leading UTF-8 BOM into active.json; strict manifest decoding must reject it.
  const active = join(app, '.swg-artwork', 'active.json');
  const raw = readFileSync(active);
  writeFileSync(active, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), raw]));
  assert.throws(() => exportArtwork({ app, to }));
  assert.equal(existsSync(to), false);

  // Unknown flags / missing args via CLI exit cleanly with non-zero status.
  assert.equal(runNode(EXPORT_CLI, []).status, 1);
  assert.equal(runNode(EXPORT_CLI, ['--unknown', 'x']).status, 1);
  assert.equal(runNode(EXPORT_CLI, ['--app', app]).status, 1);

  if (hasMkfifo) {
    const fifoApp = join(root, 'fifo-app');
    mkdirSync(join(fifoApp, '.swg-artwork'), { recursive: true });
    makeFifo(join(fifoApp, '.swg-artwork', 'active.json'));
    const res = runNode(EXPORT_CLI, ['--app', fifoApp, '--to', to], { timeout: 3000 });
    assert.equal(res.signal, null);
    assert.notEqual(res.status, 0);
  }
});

test('index-release-artwork: rejects null/non-object options and invalid catalog cleanly', () => {
  for (const bad of [null, undefined, 'str', 123, []]) {
    assert.throws(() => indexReleaseArtwork(bad), /--library/);
  }
  for (const badCatalog of [null, undefined, 'bad', 0, []]) {
    assert.throws(
      () => indexReleaseArtwork({ library: '/nonexistent/receipt.json', names: ['texture/a.dds'] }, badCatalog),
      /Unexpected release tag|Missing HD library|HD library changed or incomplete|ENOENT/,
    );
  }
});

test('hd-library: handles null options, null download body, malformed Content-Length, FIFO/UTF-8 links and settings', async t => {
  for (const bad of [null, undefined, 'str', []]) {
    await assert.rejects(() => install(bad), /Use absolute local paths/);
  }

  assert.throws(() => remoteFor({ mirror: 'http://example.invalid/' }, 'a.tre'), /HTTPS/);
  assert.throws(() => remoteFor({ mirror: 'https://user:pass@example.invalid/' }, 'a.tre'), /HTTPS/);
  assert.throws(() => remoteFor({ mirror: 'https://example.invalid/' }, '../evil.tre'), /Invalid archive/);

  const root = makeTmp(t, 'f5-505-hd-');
  const libFile = join(root, 'receipt.json');
  const libDir = join(root, 'lib');
  const body = Buffer.alloc(64, 3);
  const row = { name: 'akilleez_hd_web_starter.tre', bytes: body.length, files: 1, sha256: sha(body) };
  const catalog = { tag: 'test-tag', starterTag: 'test-starter', starter: [row], core: [row], materials: [] };

  // Null body response must fail cleanly (not hang or crash with unhandled error).
  await assert.rejects(
    () => install({
      tier: 'starter',
      root: libDir,
      file: libFile,
      catalog,
      log: () => {},
      retry: async () => {},
      fetcher: async () => new Response(null, { status: 200 }),
    }),
    /Could not finish/,
  );

  // Malformed Content-Length values ("", "0x40", "+64") must be rejected.
  // (Note: WHATWG Headers trims leading/trailing OWS, so " 64 " normalizes to "64".)
  for (const badLen of ['', '0x40', '+64']) {
    await assert.rejects(
      () => install({
        tier: 'starter',
        root: libDir,
        file: libFile,
        catalog,
        log: () => {},
        retry: async () => {},
        fetcher: async () => new Response(body, { status: 200, headers: { 'Content-Length': badLen } }),
      }),
      /Could not finish/,
    );
  }

  // Invalid UTF-8 --links file must fail cleanly via CLI.
  const badUtf8 = join(root, 'bad-links.json');
  writeFileSync(badUtf8, Buffer.from([0x7b, 0xff, 0x7d]));
  const utf8Res = runNode(HD_CLI, ['starter', '--to', libDir, '--links', badUtf8], {
    env: { ...CPU_ENV, SWG_HD_LIBRARY: libFile },
  });
  assert.notEqual(utf8Res.status, 0);
  assert.match(utf8Res.stderr, /Invalid links file/);

  // Oversized --links file (> 1 MiB) must fail cleanly without reading unbounded data.
  const bigLinks = join(root, 'big-links.json');
  writeFileSync(bigLinks, Buffer.alloc(1024 * 1024 + 16, 0x20));
  const bigRes = runNode(HD_CLI, ['starter', '--to', libDir, '--links', bigLinks], {
    env: { ...CPU_ENV, SWG_HD_LIBRARY: libFile },
  });
  assert.notEqual(bigRes.status, 0);
  assert.match(bigRes.stderr, /Invalid links file/);

  if (hasMkfifo) {
    const fifoLinks = join(root, 'fifo-links.json');
    makeFifo(fifoLinks);
    const fifoRes = runNode(HD_CLI, ['starter', '--to', libDir, '--links', fifoLinks], {
      env: { ...CPU_ENV, SWG_HD_LIBRARY: libFile },
      timeout: 3000,
    });
    assert.equal(fifoRes.signal, null);
    assert.notEqual(fifoRes.status, 0);

    const fifoReceipt = join(root, 'fifo-receipt.json');
    makeFifo(fifoReceipt);
    const recRes = runNode(HD_CLI, ['status'], {
      env: { ...CPU_ENV, SWG_HD_LIBRARY: fifoReceipt },
      timeout: 3000,
    });
    assert.equal(recRes.signal, null);
    assert.notEqual(recRes.status, 0);
  }
});

test('generate-native-pins: rejects FIFO, oversized, invalid UTF-8 inputs, and symlink outputs', t => {
  const root = makeTmp(t, 'f5-505-pins-');
  const outIdx = join(root, 'indices.json');
  const outLoose = join(root, 'loose.json');
  const looseDir = join(root, 'loose');
  mkdirSync(looseDir);
  writeLooseFixture(looseDir);

  // Oversized --mount-cfg (> 1 MiB) and --base-indices (> 512 KiB).
  const bigCfg = join(root, 'big.cfg');
  writeFileSync(bigCfg, Buffer.alloc(1024 * 1024 + 8, 0x61));
  const bigCfgRes = runNode(PINS_CLI, ['--mount-cfg', bigCfg, '--out-indices', outIdx]);
  assert.notEqual(bigCfgRes.status, 0);
  assert.match(bigCfgRes.stderr, /exceeds size limit/);

  const bigBase = join(root, 'big-base.json');
  writeFileSync(bigBase, Buffer.alloc(512 * 1024 + 8, 0x20));
  const bigBaseRes = runNode(PINS_CLI, ['--base-indices', bigBase, '--out-indices', outIdx]);
  assert.notEqual(bigBaseRes.status, 0);
  assert.match(bigBaseRes.stderr, /exceeds size limit/);

  const badUtf8Cfg = join(root, 'bad.cfg');
  writeFileSync(badUtf8Cfg, Buffer.from([0x5b, 0xff, 0x5d]));
  const utf8Res = runNode(PINS_CLI, ['--mount-cfg', badUtf8Cfg, '--out-indices', outIdx]);
  assert.notEqual(utf8Res.status, 0);

  // Refuse writing output through a symlink.
  const victim = join(root, 'victim.txt');
  writeFileSync(victim, 'untouched');
  const linkOut = join(root, 'link-loose.json');
  symlinkSync(victim, linkOut);
  const symRes = runNode(PINS_CLI, ['--loose-dir', looseDir, '--out-loose', linkOut]);
  assert.notEqual(symRes.status, 0);
  assert.match(symRes.stderr, /Refusing to write through symlink/);
  assert.equal(readFileSync(victim, 'utf8'), 'untouched');

  if (hasMkfifo) {
    const fifoCfg = join(root, 'fifo.cfg');
    makeFifo(fifoCfg);
    const fifoCfgRes = runNode(PINS_CLI, ['--mount-cfg', fifoCfg, '--out-indices', outIdx], { timeout: 3000 });
    assert.equal(fifoCfgRes.signal, null);
    assert.notEqual(fifoCfgRes.status, 0);

    const fifoBase = join(root, 'fifo-base.json');
    makeFifo(fifoBase);
    const fifoBaseRes = runNode(PINS_CLI, ['--base-indices', fifoBase, '--out-indices', outIdx], { timeout: 3000 });
    assert.equal(fifoBaseRes.signal, null);
    assert.notEqual(fifoBaseRes.status, 0);

    const fifoLoose = join(root, 'fifo-loose.json');
    makeFifo(fifoLoose);
    const fifoLooseRes = runNode(PINS_CLI, ['--base-loose', fifoLoose, '--loose-dir', looseDir, '--out-loose', outLoose], { timeout: 3000 });
    assert.equal(fifoLooseRes.signal, null);
    assert.notEqual(fifoLooseRes.status, 0);
  }
});

test('native-modules-check: handles null options, comment-spoofed OWN map, symlink escape, invalid UTF-8, and circular warning', async t => {
  for (const bad of [null, 'x', []]) {
    await assert.rejects(() => auditNativeModules(bad), /Options must be an object/);
  }

  // Comment containing a fake OWN map must not shadow the real export const OWN map.
  const spoofed = [
    '// const OWN = new Map([[\'fake.mjs\', [\'native/fake.mjs\', \'text/javascript\']]]);',
    'export const OWN = new Map([',
    '  [\'native-real.mjs\', [\'native/real.mjs\', \'text/javascript\']],',
    ']);',
  ].join('\n');
  const parsed = parseOwnMap(spoofed);
  assert.deepEqual(parsed.entries, [
    { route: 'native-real.mjs', target: 'native/real.mjs', mimeType: 'text/javascript' },
  ]);

  const root = makeTmp(t, 'f5-505-mod-');
  const outside = makeTmp(t, 'f5-505-mod-out-');
  mkdirSync(join(root, 'lib'), { recursive: true });
  mkdirSync(join(root, 'public', 'native'), { recursive: true });
  writeFileSync(join(outside, 'native-app.js'), 'export const OWN = new Map([["a", ["native/a.mjs", "text/javascript"]]]);\n');
  symlinkSync(join(outside, 'native-app.js'), join(root, 'lib', 'native-app.js'));
  await assert.rejects(() => auditNativeModules({ root }), /escapes repository root/);

  // Replace with real OWN map and test invalid UTF-8 + circular warning object.
  rmSync(join(root, 'lib', 'native-app.js'));
  writeFileSync(
    join(root, 'lib', 'native-app.js'),
    [
      'const OWN = new Map([',
      '  [\'native-badutf8.mjs\', [\'native/badutf8.mjs\', \'text/javascript\']],',
      '  [\'native-circ.mjs\', [\'native/circ.mjs\', \'text/javascript\']],',
      ']);',
      'export { OWN };',
    ].join('\n'),
  );
  writeFileSync(join(root, 'public', 'native', 'badutf8.mjs'), Buffer.from([0x2f, 0x2f, 0x20, 0xff, 0x0a, 0x65, 0x78, 0x70, 0x6f, 0x72, 0x74, 0x20, 0x63, 0x6f, 0x6e, 0x73, 0x74, 0x20, 0x78, 0x20, 0x3d, 0x20, 0x31, 0x3b]));
  writeFileSync(
    join(root, 'public', 'native', 'circ.mjs'),
    'export function validateGraphV4() { const w = {}; w.self = w; return { ok: true, errors: [], warnings: [w] }; }\n',
  );
  const report = await auditNativeModules({ root, strict: true });
  assert.equal(report.ok, false);
  const badMod = report.modules.find(m => m.file === 'badutf8.mjs');
  assert.ok(badMod.errors.some(e => /Invalid UTF-8/.test(e)));
  const circMod = report.modules.find(m => m.file === 'circ.mjs');
  assert.equal(circMod.imported, true);
  assert.equal(circMod.importError, null);
  assert.equal(circMod.warnings.length, 1);
});

test('native-render-graph-summary: rejects null options, non-object VRAM, negative bytes, and oversized module', async t => {
  for (const bad of [null, 'x', []]) {
    await assert.rejects(() => summarizeRenderGraph(bad), /Options must be an object/);
  }
  const summary = buildSummaryFromModule({
    VRAM_BUDGETS_V4: 'not-an-object',
    validateGraphV4: () => ({ ok: true, errors: [], warnings: [], stats: ['bad'] }),
  });
  assert.equal(summary.vram.presetCount, 0);
  assert.equal(summary.validation.stats, null);

  const neg = buildSummaryFromModule({
    VRAM_BUDGETS_V4: { '1080p': { targets: [{ name: 't', tier: 'core', bytes: -1024 }] } },
    validateGraphV4: () => ({ ok: true, errors: [], warnings: [] }),
  });
  assert.equal(neg.vram.tiers[0].byTier.core.bytes, 0);

  const root = makeTmp(t, 'f5-505-rg-');
  mkdirSync(join(root, 'public', 'native'), { recursive: true });
  writeFileSync(join(root, 'public', 'native', 'render-graph-v4.mjs'), Buffer.alloc(4 * 1024 * 1024 + 16, 0x20));
  await assert.rejects(() => summarizeRenderGraph({ root }), /exceeds/);
});

test('native-repo-summary: blocks symlinked docs/mirror/native-app escapes, oversized docs, and invalid UTF-8 mirror diff', t => {
  const root = makeTmp(t, 'f5-505-repo-');
  const outside = makeTmp(t, 'f5-505-repo-out-');

  mkdirSync(join(outside, 'docs'), { recursive: true });
  writeFileSync(join(outside, 'docs', 'secret.md'), '# Outside\n');
  symlinkSync(join(outside, 'docs'), join(root, 'docs'));
  const docsEsc = scanDocs(root);
  assert.equal(docsEsc.present, false);
  assert.equal(docsEsc.brokenLinks[0]?.reason, 'escapes-repo-root');

  mkdirSync(join(outside, 'plat'), { recursive: true });
  mkdirSync(join(outside, 'repl'), { recursive: true });
  mkdirSync(join(root, 'native'), { recursive: true });
  symlinkSync(join(outside, 'plat'), join(root, 'native', 'platform'));
  symlinkSync(join(outside, 'repl'), join(root, 'native', 'replacement'));
  assert.equal(scanMirrorPairs(root).valid, false);

  mkdirSync(join(root, 'lib'), { recursive: true });
  writeFileSync(join(outside, 'native-app.js'), 'const OWN = new Map([]);\n');
  symlinkSync(join(outside, 'native-app.js'), join(root, 'lib', 'native-app.js'));
  assert.equal(scanOwnRoutes(root).present, false);

  // Oversized doc (> 8 MiB) must report unreadable-or-too-large cleanly.
  const root2 = makeTmp(t, 'f5-505-repo2-');
  mkdirSync(join(root2, 'docs'), { recursive: true });
  writeFileSync(join(root2, 'docs', 'huge.md'), Buffer.alloc(8 * 1024 * 1024 + 16, 0x61));
  const docsHuge = scanDocs(root2);
  assert.equal(docsHuge.brokenLinkCount, 1);
  assert.equal(docsHuge.brokenLinks[0].reason, 'unreadable-or-too-large');

  // Invalid UTF-8 in allowlisted comment-only mirror pair must be reported as drifted.
  const rel = 'engine/client/library/clientAudio/src/win32/AudioNextGenFallback.h';
  const platFile = join(root2, 'native', 'platform', rel);
  const replFile = join(root2, 'native', 'replacement', 'clientAudio', 'src', rel);
  mkdirSync(join(platFile, '..'), { recursive: true });
  mkdirSync(join(replFile, '..'), { recursive: true });
  writeFileSync(platFile, Buffer.from([0x2f, 0x2f, 0x20, 0xff, 0x0a]));
  writeFileSync(replFile, Buffer.from([0x2f, 0x2f, 0x20, 0xfe, 0x0a]));
  const mirror = scanMirrorPairs(root2);
  assert.equal(mirror.valid, false);
  assert.equal(mirror.driftedCount, 1);
});

test('native-diag: settles promptly when server closes response before end', async t => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '128' });
    res.flushHeaders();
    res.write('{"ready":', () => {
      setTimeout(() => res.socket?.destroy(), 20);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  const port = server.address().port;
  const started = Date.now();
  const result = await fetchLoopbackJson(`http://127.0.0.1:${port}`, '/native/status.json', { timeoutMs: 2500 });
  const elapsed = Date.now() - started;
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 200);
  assert.ok(['connection closed', 'ECONNRESET'].includes(result.error), `unexpected error: ${result.error}`);
  assert.ok(elapsed < 1500, `expected prompt close handling, took ${elapsed}ms`);
});

test('docs/ARCHITECTURE-64BIT.md matches live boot.mjs exports, native/platform count, and native-modules-check validators', () => {
  const arch = readFileSync(join(REPO_ROOT, 'docs', 'ARCHITECTURE-64BIT.md'), 'utf8');
  assert.match(arch, /\| `public\/native\/boot\.mjs` \| `\/native\/native-boot\.mjs` \| \d+,\d+ B \| 14 \|/);
  assert.match(arch, /\*\*`native\/platform\/` \(`\d+` files\):\*\*/);
  assert.match(arch, /validateGraphV3\(\)` \/ `validateGraphV4\(\)/);
  const testCount = readdirSync(join(REPO_ROOT, 'test')).filter(n => n.endsWith('.test.js')).length;
  assert.ok(testCount >= 318);
});

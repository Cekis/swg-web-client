import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { runBench } from '../tools/native-bench.mjs';
import { parseArgs as parseDiagArgs } from '../tools/native-diag.mjs';
import { stageArtwork } from '../tools/native-artwork.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);

const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

function makeTmp(t, prefix = 'w6-batch2-') {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function artworkFixture(t) {
  const root = makeTmp(t, 'w6-export-');
  const app = join(root, 'app');
  const from = join(root, 'update');
  const to = join(root, 'public-art');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  writeFileSync(join(app, 'client.cfg'), 'private');
  writeFileSync(join(app, 'SwgClient.wasm'), 'private');
  const data = Buffer.alloc(36, 9);
  data.write('FORM');
  data.writeUInt32BE(28, 4);
  data.write('MESH', 8);
  writeFileSync(join(from, 'appearance/model.msh'), data);
  const staged = stageArtwork({ app, from });
  return { root, app, to, staged };
}

test('export-native-artwork recovers stale dead-PID locks and cleans leftover tombstones without bricking target', t => {
  const f = artworkFixture(t);
  mkdirSync(f.to);

  // Leftover empty tombstone and tombstone with regular owner.json are cleaned up cleanly.
  const staleEmpty = join(f.to, `.export.lock.stale-${randomUUID()}`);
  const staleWithOwner = join(f.to, `.export.lock.stale-${randomUUID()}`);
  mkdirSync(staleEmpty);
  mkdirSync(staleWithOwner);
  writeFileSync(join(staleWithOwner, 'owner.json'), JSON.stringify({ pid: 999999, startedAt: 1 }));

  const exported = exportArtwork({ app: f.app, to: f.to });
  assert.deepEqual(exported, f.staged);
  assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);

  // Dead-PID active .export.lock is recovered and tombstone is removed.
  const lock = join(f.to, '.export.lock');
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: 999999, startedAt: 1 }));
  assert.deepEqual(exportArtwork({ app: f.app, to: f.to }), f.staged);
  assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);

  // Unexpected entry inside a stale tombstone path is still strictly rejected.
  const poisonedTombstone = join(f.to, `.export.lock.stale-${randomUUID()}`);
  mkdirSync(poisonedTombstone);
  writeFileSync(join(poisonedTombstone, 'unexpected.txt'), 'nope');
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Use a dedicated artwork directory/);
  assert.equal(existsSync(poisonedTombstone), true);
  rmSync(poisonedTombstone, { recursive: true });

  // Symlink wearing a stale tombstone name is strictly rejected without removing link target.
  const outside = join(f.root, 'outside');
  mkdirSync(outside);
  const symTombstone = join(f.to, `.export.lock.stale-${randomUUID()}`);
  symlinkSync(outside, symTombstone, 'dir');
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Use a dedicated artwork directory/);
  assert.equal(existsSync(outside), true);
  rmSync(symTombstone);

  // Source guards: hard error on tombstone cleanup failure, EEXIST ignored on mkdirSync(target),
  // and releaseLock() in finally cannot mask an active error.
  const src = readFileSync(TOOL('export-native-artwork.mjs'), 'utf8');
  assert.match(src, /throw Error\(`Failed to remove stale \$\{lockName\} tombstone/);
  assert.match(src, /catch \(e\) \{ if \(e\?\.code !== 'EEXIST'\) throw e; \}/);
  assert.match(src, /let hasError = false;[\s\S]*if \(hasError\) console\.warn\(/);
});

test('hd-library rejects duplicate JSON keys in links and settings and handles empty SWG_HD_LIBRARY in menu', t => {
  const work = makeTmp(t, 'w6-hd-');
  const settingsPath = join(work, 'settings.json');
  const libDir = join(work, 'lib');
  mkdirSync(libDir);

  // Duplicate key in --links JSON is rejected with Invalid links file.
  const dupLinks = join(work, 'dup-links.json');
  writeFileSync(
    dupLinks,
    '{"akilleez_hd_web_starter.tre":"https://a.example/1","akilleez_hd_web_starter.tre":"https://b.example/2"}',
  );
  const linksRes = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'starter', '--to', libDir, '--links', dupLinks],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: settingsPath }, timeout: 10000 },
  );
  assert.equal(linksRes.status, 1);
  assert.match(linksRes.stderr, /Invalid links file/);
  assert.doesNotMatch(linksRes.stderr, /a\.example|b\.example/);

  // Duplicate key in settings JSON is rejected cleanly.
  const dupSettings = join(work, 'dup-settings.json');
  writeFileSync(
    dupSettings,
    JSON.stringify({
      version: 1,
      tier: 'starter',
      id: 'a'.repeat(64),
      root: libDir,
      stamps: ['1:2:3:4:5'],
    }).replace('"version":1', '"version":1,"version":1'),
  );
  const settingsRes = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'status'],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: dupSettings }, timeout: 10000 },
  );
  assert.equal(settingsRes.status, 1);
  assert.match(settingsRes.stderr, /Not an HD settings file/);

  // Interactive menu treats SWG_HD_LIBRARY='' as disabled (matching lib/hd-library.js:152).
  const menuRes = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), '--menu'],
    { encoding: 'utf8', input: '1\n', env: { ...CPU_ENV, SWG_HD_LIBRARY: '' }, timeout: 10000 },
  );
  assert.equal(menuRes.status, 0, menuRes.stderr);
  assert.match(menuRes.stdout, /HD library is disabled/);

  // Verify parseUniqueJson is used in both locations and handle.close() cannot mask download errors.
  const src = readFileSync(TOOL('hd-library.mjs'), 'utf8');
  assert.match(src, /import \{ parseUniqueJson \} from '\.\.\/lib\/native-artwork\.js'/);
  assert.equal((src.match(/JSON\.parse\(/g) ?? []).length, 0);
  assert.equal((src.match(/parseUniqueJson\(/g) ?? []).length, 2);
  assert.match(src, /if \(closeError && !hasError\) throw closeError;/);
});

test('native-bench verifies payloads on iteration 0 even when warmup is 0', async () => {
  const src = readFileSync(TOOL('native-bench.mjs'), 'utf8');
  assert.match(src, /exec\(i,\s*warmup === 0 && i === 0\)/);

  const report = await runBench({ iterations: 1, warmup: 0, archiveBytes: 64 });
  assert.equal(report.config.iterations, 1);
  assert.equal(report.config.warmup, 0);
  assert.equal(report.endpoints.archiveRange.bytesTotal, 64);
});

test('native-diag checks --help/-h before validating --url/--port/--timeout', () => {
  for (const args of [
    ['--url', 'bad', '--help'],
    ['--url', 'bad', '-h'],
    ['--port', 'bad', '--help'],
    ['--timeout', '1', '--help'],
    ['--url', 'http://127.0.0.1:8787', '--port', '9000', '--help'],
  ]) {
    const parsed = parseDiagArgs(args);
    assert.equal(parsed.help, true);
    const res = spawnSync(process.execPath, [TOOL('native-diag.mjs'), ...args], {
      encoding: 'utf8',
      env: CPU_ENV,
      timeout: 10000,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    assert.match(res.stdout, /Usage: node tools\/native-diag\.mjs/);
  }

  // Without --help, invalid URL still fails with exit code 2.
  const bad = spawnSync(process.execPath, [TOOL('native-diag.mjs'), '--url', 'bad'], {
    encoding: 'utf8',
    env: CPU_ENV,
    timeout: 10000,
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Refusing non-loopback/);
});

test('check-native-refresh and check-native-viewport unref killTimer, avoid server TDZ, and guard browser.kill', () => {
  for (const file of ['check-native-refresh.mjs', 'check-native-viewport.mjs']) {
    const src = readFileSync(TOOL(file), 'utf8');
    assert.match(src, /killTimer\.unref\?\.\(\)/, `${file} must unref killTimer`);

    const serverDeclIdx = src.indexOf('const server = createServer(');
    const sigRegIdx = src.search(/for\s*\(const signal of \['SIGINT', 'SIGTERM'\]\)\s*process\.(?:on|once)\(signal,\s*onSignal\)/);
    assert.ok(serverDeclIdx > 0, `${file} missing server declaration`);
    assert.ok(sigRegIdx > serverDeclIdx, `${file} registers signal handlers before const server`);

    const killMatches = [...src.matchAll(/browser\.kill\(/g)];
    assert.ok(killMatches.length >= 3, `${file} expected guarded browser.kill calls`);
    const hasGuardedHelper = /const sendBrowserSignal\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?try\s*\{\s*fallback\(\);\s*\}\s*catch\s*\{\s*\}/.test(src);
    for (const m of killMatches) {
      const before = src.slice(Math.max(0, m.index - 48), m.index);
      const directTry = /try\s*\{\s*$/.test(before);
      const viaHelper = hasGuardedHelper && /sendBrowserSignal\([^)]+,\s*\(\)\s*=>\s*$/.test(before);
      assert.ok(directTry || viaHelper, `${file} has unguarded browser.kill call`);
    }
  }
});

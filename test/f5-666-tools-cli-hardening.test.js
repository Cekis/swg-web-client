import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfiguredFeed } from '../tools/check-release-artwork.mjs';
import { checkForbiddenTokens, checkOwnFiles } from '../tools/flywheel-doctor.mjs';
import { parseArgs as parseSummaryArgs } from '../tools/flywheel-summary.mjs';
import { parseArgs as parseRepoSummaryArgs } from '../tools/native-repo-summary.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = (name) => join(REPO_ROOT, 'tools', name);
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

function makeTempDir(t, prefix = 'f5-666-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeFifo(fifoPath) {
  return spawnSync('mkfifo', [fifoPath], { encoding: 'utf8' }).status === 0;
}

function runCli(script, args, env = CPU_ENV, timeout = 5000) {
  const res = spawnSync(process.execPath, [TOOL(script), ...args], {
    env,
    encoding: 'utf8',
    timeout,
  });
  return {
    status: res.status,
    signal: res.signal,
    timedOut: res.error?.code === 'ETIMEDOUT',
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

function makeFakeGitRepo(t) {
  const dir = makeTempDir(t, 'f5-666-repo-');
  const env = {
    ...CPU_ENV,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  };
  const git = (args) => {
    const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
  };
  git(['init', '-q']);
  git(['config', 'user.email', 'tester@example.test']);
  git(['config', 'user.name', 'Tester']);
  git(['remote', 'add', 'origin', 'https://example.invalid/upstream.git']);
  git(['remote', 'set-url', '--push', 'origin', 'no_push']);
  git(['remote', 'add', 'fork', 'https://github.com/Akilleez-QA/swg-web-client.git']);
  return { dir, env };
}

test('generate-native-pins redacts unknown/duplicate options, sanitizes TRE magic, hides host paths on missing loose root, and omits stack traces', (t) => {
  const work = makeTempDir(t, 'f5-666-pins-');

  const credFlag = '--https://alice:s3cr3t@example.test/api?token=tok123';
  const resCred = runCli('generate-native-pins.mjs', [credFlag]);
  assert.equal(resCred.status, 1);
  assert.doesNotMatch(resCred.stderr, /s3cr3t|tok123/);
  assert.doesNotMatch(resCred.stderr, /\n\s+at\s+/);
  assert.match(resCred.stderr, /\[REDACTED\]/);

  const fileFlag = '--file:///var/private/pins.json';
  const resFile = runCli('generate-native-pins.mjs', [fileFlag]);
  assert.equal(resFile.status, 1);
  assert.doesNotMatch(resFile.stderr, /pins\.json/);
  assert.doesNotMatch(resFile.stderr, /\n\s+at\s+/);
  assert.match(resFile.stderr, /\[REDACTED\]/);

  // Non-printable bytes in TRE magic are sanitized to '?'.
  const hdDir = join(work, 'hd');
  mkdirSync(hdDir);
  const badMagic = Buffer.alloc(64);
  Buffer.from([0x1b, 0x5b, 0x33, 0x31, 0x6d, 0x58, 0x07, 0x0a]).copy(badMagic, 0);
  writeFileSync(join(hdDir, 'full_hd_esc.tre'), badMagic);
  const magicRes = runCli('generate-native-pins.mjs', ['--hd-dir', hdDir, '--out-indices', join(work, 'idx.json')]);
  assert.equal(magicRes.status, 1);
  assert.doesNotMatch(magicRes.stderr, /\x1b|\x07|\n\s+at\s+/);
  assert.match(magicRes.stderr, /Invalid TRE magic in full_hd_esc\.tre: \?\[31mX\?\?/);

  // The root files are optional now; with no loose file at all the tool refuses plainly, without the path.
  const looseDir = join(work, 'loose-secret-dir');
  mkdirSync(looseDir);
  const looseRes = runCli('generate-native-pins.mjs', ['--loose-dir', looseDir, '--out-loose', join(work, 'loose.json')]);
  assert.equal(looseRes.status, 1);
  assert.match(looseRes.stderr, /No loose files to pin/);
  assert.equal(looseRes.stderr.includes('loose-secret-dir'), false);
  assert.doesNotMatch(looseRes.stderr, /\n\s+at\s+/);

  // Non-existent --hd-dir redacts the path and emits no stack trace.
  const missingDir = join(work, 'nonexistent-secret-hd');
  const missRes = runCli('generate-native-pins.mjs', ['--hd-dir', missingDir, '--out-indices', join(work, 'i.json')]);
  assert.equal(missRes.status, 1);
  assert.equal(missRes.stderr.includes('nonexistent-secret-hd'), false);
  assert.doesNotMatch(missRes.stderr, /\n\s+at\s+/);
});

test('hd-library rejects NUL bytes in SWG_HD_LIBRARY and settings root, and redacts error messages', (t) => {
  const work = makeTempDir(t, 'f5-666-hd-');
  const hdSrc = readFileSync(TOOL('hd-library.mjs'), 'utf8');
  assert.match(hdSrc, /file\.includes\('\\0'\)/);
  assert.match(hdSrc, /data\.root\.includes\('\\0'\)/);
  assert.match(hdSrc, /redactSecrets\(error\?\.message/);

  // Settings file with NUL byte inside root is rejected before filesystem calls.
  const settingsPath = join(work, 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({
    version: 1,
    tier: 'starter',
    id: 'a'.repeat(64),
    root: join(work, 'bad\0root'),
    stamps: ['1:2:3:4:5'],
  }));
  const resRootNul = runCli('hd-library.mjs', ['status'], {
    ...CPU_ENV,
    SWG_HD_LIBRARY: settingsPath,
  });
  assert.equal(resRootNul.status, 1);
  assert.match(resRootNul.stderr, /Not an HD settings file/);

  // Credential-bearing --mirror URL must not leak username/password/query in stderr.
  const mirrorRes = runCli(
    'hd-library.mjs',
    ['starter', '--to', join(work, 'lib'), '--mirror', 'https://alice:s3cr3t@example.test/files?token=tok123'],
    { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'hd.json') },
  );
  assert.equal(mirrorRes.status, 1);
  assert.doesNotMatch(mirrorRes.stderr, /s3cr3t|tok123/);

  // Non-existent --links path redacts host directory path in OS error message.
  const linksRes = runCli(
    'hd-library.mjs',
    ['starter', '--to', join(work, 'lib2'), '--links', join(work, 'secret-links-dir', 'links.json')],
    { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'hd2.json') },
  );
  assert.equal(linksRes.status, 1);
  assert.equal(linksRes.stderr.includes('secret-links-dir'), false);
});

test('flywheel-doctor blocks symlinks and FIFOs in checkOwnFiles and checkForbiddenTokens and rejects NUL in --root', (t) => {
  const work = makeTempDir(t, 'f5-666-doc-');
  const outside = makeTempDir(t, 'f5-666-doc-out-');
  mkdirSync(join(work, 'lib'), { recursive: true });
  mkdirSync(join(work, 'public', 'native'), { recursive: true });

  const outsideApp = join(outside, 'native-app.js');
  writeFileSync(
    outsideApp,
    "const OWN = new Map([['native-boot.mjs', ['native/boot.mjs', 'text/javascript']]]);\n",
  );
  writeFileSync(join(work, 'public', 'native', 'boot.mjs'), 'export const ok = true;\n');
  writeFileSync(join(work, 'public', 'native', 'native.css'), '#stage { height: 100vh; }\n');

  // Symlinked lib/native-app.js must not be followed.
  symlinkSync(outsideApp, join(work, 'lib', 'native-app.js'));
  const ownSym = checkOwnFiles(work);
  assert.equal(ownSym.ok, false);
  assert.equal(ownSym.detail, 'missing lib/native-app.js');

  // Symlinked public/native/boot.mjs must not be followed by checkForbiddenTokens.
  const outsideBoot = join(outside, 'boot.mjs');
  writeFileSync(outsideBoot, 'export const clean = true;\n');
  rmSync(join(work, 'public', 'native', 'boot.mjs'));
  symlinkSync(outsideBoot, join(work, 'public', 'native', 'boot.mjs'));
  const tokSym = checkForbiddenTokens(work);
  assert.equal(tokSym.ok, false);
  assert.deepEqual(tokSym.missing, ['public/native/boot.mjs']);

  // FIFO at lib/native-app.js must fail immediately without blocking.
  const fifoWork = makeTempDir(t, 'f5-666-doc-fifo-');
  mkdirSync(join(fifoWork, 'lib'), { recursive: true });
  const appFifo = join(fifoWork, 'lib', 'native-app.js');
  if (makeFifo(appFifo)) {
    const fifoOwn = checkOwnFiles(fifoWork);
    assert.equal(fifoOwn.ok, false);
    assert.equal(fifoOwn.detail, 'missing lib/native-app.js');
  }

  // parseArgs rejects NUL byte in --root and both readers enforce O_NOFOLLOW.
  const docSrc = readFileSync(TOOL('flywheel-doctor.mjs'), 'utf8');
  assert.match(docSrc, /val\.includes\('\\0'\)/);
  assert.equal((docSrc.match(/constants\.O_NOFOLLOW/g) ?? []).length, 2);
});

test('flywheel-summary rejects live symlinks in history path and NUL bytes in --history/--repo', (t) => {
  const repo = makeFakeGitRepo(t);
  const outside = makeTempDir(t, 'f5-666-sum-out-');
  const realHist = join(outside, 'secret-history.jsonl');
  writeFileSync(realHist, '{"head":"abc123","tests":1,"pass":1,"fail":0,"skipped":0,"ok":true}\n');
  const symHist = join(repo.dir, 'history-link.jsonl');
  symlinkSync(realHist, symHist);

  const symRes = runCli('flywheel-summary.mjs', ['--repo', repo.dir, '--history', symHist], repo.env);
  assert.equal(symRes.status, 1);
  assert.match(symRes.stderr, /History path must not be a symlink/);
  assert.doesNotMatch(symRes.stderr, /abc123|secret-history/);

  assert.throws(() => parseSummaryArgs(['--history', `${symHist}\0x`]), /Invalid value for --history/);
  assert.throws(() => parseSummaryArgs(['--repo', `${repo.dir}\0x`]), /Invalid value for --repo/);
  // Non-safe integer --limit is rejected.
  assert.throws(() => parseSummaryArgs(['--limit=999999999999999999999']), /Invalid --limit/);
});

test('native-repo-summary, check-release-artwork, export-native-artwork, index-release-artwork, and stage-release-artwork harden CLI bounds and redaction', async (t) => {
  // native-repo-summary rejects NUL in --root.
  assert.throws(() => parseRepoSummaryArgs(['--root', '/tmp/a\0b']), /Missing value for --root/);
  assert.throws(() => parseRepoSummaryArgs(['--root=/tmp/a\0b']), /Missing value for --root/);

  // check-release-artwork rejects NUL in configured feed URL.
  await assert.rejects(
    () => checkConfiguredFeed('https://publisher.example.test/\0bad', async () => Response.json({ version: 1, files: [] })),
    /Missing artwork directory/,
  );

  // export-native-artwork redacts missing path error and exits 1 without stack trace.
  const work = makeTempDir(t, 'f5-666-art-');
  const missingApp = join(work, 'private-missing-app');
  const expRes = runCli('export-native-artwork.mjs', ['--app', missingApp, '--to', join(work, 'out')]);
  assert.equal(expRes.status, 1);
  assert.equal(expRes.stderr.includes('private-missing-app'), false);
  assert.doesNotMatch(expRes.stderr, /\n\s+at\s+/);

  // index-release-artwork & stage-release-artwork wire redactSecrets on CLI error path.
  for (const script of ['index-release-artwork.mjs', 'stage-release-artwork.mjs']) {
    const src = readFileSync(TOOL(script), 'utf8');
    assert.match(src, /redactSecrets\(error\?\.message/);
    const res = runCli(script, ['--library', 'relative/user:pw999@example.org', 'texture/panel.dds']);
    assert.equal(res.status, 1);
    assert.doesNotMatch(res.stderr, /pw999|\n\s+at\s+/);
  }
});

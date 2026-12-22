import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);

const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

function makeTmp(t, prefix = 'w10-hd-race-') {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function loadAcquireHarness(deps) {
  const src = readFileSync(TOOL('hd-library.mjs'), 'utf8');
  const lines = src.split('\n');
  const extract = (prefix) => {
    const start = lines.findIndex(line => line.startsWith(prefix));
    assert.ok(start >= 0, `missing ${prefix}`);
    if (prefix.startsWith('const ')) return lines[start];
    let depth = 0;
    const out = [];
    for (let i = start; i < lines.length; i++) {
      for (const ch of lines[i]) {
        if (ch === '{') depth++;
        if (ch === '}') depth--;
      }
      out.push(lines[i]);
      if (depth === 0 && i >= start) break;
    }
    return out.join('\n');
  };
  const snippet = [
    extract('const regular = '),
    extract('const noLink = '),
    extract('const postCreateCopyError = '),
    extract('async function acquire('),
    'acquire',
  ].join('\n');
  return vm.runInNewContext(snippet, deps, { filename: 'hd-library-acquire-harness.mjs' });
}

test('W10 hd-library acquire COPYFILE_EXCL cleanup uses post-create error allowlist and regular nlink===1n guard', async () => {
  const row = { name: 'sample.tre', bytes: 100, sha256: 'a'.repeat(64) };
  const makeFileStat = (size = 42n, nlink = 1n, isFile = true) => ({
    size,
    nlink,
    isFile: () => isFile,
  });

  const runAcquire = async ({ beforeCopy, copyErrorCode, afterStat, assertRealParent = () => true }) => {
    let unlinked = 0;
    let statCalls = 0;
    const targetPath = join('/lib', row.name);
    const tempPath = join('/lib', '.swg-hd-' + row.sha256 + '.part');
    const acquire = loadAcquireHarness({
      join: (...parts) => parts.join('/'),
      basename: p => p.split('/').pop(),
      fs: { COPYFILE_EXCL: 1 },
      randomUUID: () => '00000000-0000-0000-0000-000000000000',
      remoteFor: () => new URL('https://example.invalid/sample.tre'),
      receive: async () => {},
      verifyArchive: () => '1:2:3:4:5',
      rename: async () => {},
      stamp: () => '1:2:3:4:5',
      assertRealParent,
      stat: async (p) => {
        if (p === tempPath) return makeFileStat(BigInt(row.bytes), 1n, true);
        if (p === targetPath) {
          statCalls++;
          if (statCalls === 1) return undefined; // initial check
          if (statCalls === 2) return beforeCopy; // beforeCopy
          return afterStat; // post-failure stat
        }
        return undefined;
      },
      link: async () => { throw Object.assign(new Error('no link'), { code: 'EXDEV' }); },
      copyFile: async () => { throw Object.assign(new Error('copy failed'), { code: copyErrorCode }); },
      unlink: async (p) => { if (p === targetPath) unlinked++; },
    });
    await assert.rejects(
      () => acquire('/lib', row, { local: false, log: () => {}, retry: async () => {} }, new Set()),
      err => err.code === copyErrorCode,
    );
    return unlinked;
  };

  // Non-allowlisted and pre-create codes must never unlink even when a regular file exists afterwards.
  for (const code of ['EEXIST', 'EACCES', 'EPERM', 'EROFS', 'EISDIR', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'EMFILE', 'ENFILE', 'ENOENT', 'UNKNOWN', undefined]) {
    const unlinked = await runAcquire({
      beforeCopy: undefined,
      copyErrorCode: code,
      afterStat: makeFileStat(42n, 1n, true),
    });
    assert.equal(unlinked, 0, `expected no unlink for ${String(code)}`);
  }

  // Allowlisted post-create write errors unlink only a freshly created strictly partial regular file (nlink===1n, size<row.bytes).
  for (const code of ['ENOSPC', 'EDQUOT', 'EIO', 'EFBIG', 'EPIPE', 'EREMOTEIO']) {
    const unlinked = await runAcquire({
      beforeCopy: undefined,
      copyErrorCode: code,
      afterStat: makeFileStat(42n, 1n, true),
    });
    assert.equal(unlinked, 1, `expected unlink for ${code}`);
  }

  // Full-size file (size===row.bytes) is preserved to avoid unlinking a concurrently published archive (Wave 10c-2c).
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: makeFileStat(BigInt(row.bytes), 1n, true) }),
    0,
  );

  // Guard refuses to unlink pre-existing, hardlinked, non-regular, oversized, or non-real-parent entries.
  assert.equal(
    await runAcquire({ beforeCopy: makeFileStat(10n, 1n, true), copyErrorCode: 'ENOSPC', afterStat: makeFileStat(10n, 1n, true) }),
    0,
  );
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: makeFileStat(42n, 2n, true) }),
    0,
  );
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: makeFileStat(42n, 1n, false) }),
    0,
  );
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: makeFileStat(BigInt(row.bytes + 1), 1n, true) }),
    0,
  );
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: undefined }),
    0,
  );
  assert.equal(
    await runAcquire({
      beforeCopy: undefined,
      copyErrorCode: 'ENOSPC',
      afterStat: makeFileStat(42n, 1n, true),
      assertRealParent: () => { throw new Error('Unexpected file at archive path.'); },
    }),
    0,
  );
  assert.equal(
    await runAcquire({ beforeCopy: undefined, copyErrorCode: 'ENOSPC', afterStat: makeFileStat(42n, 1n, true), assertRealParent: () => false }),
    0,
  );
});

test('W10 hd-library status and detach reject symlinked parent/grandparent dirs even when SWG_HD_LIBRARY does not exist', t => {
  const work = makeTmp(t, 'w10-hd-parent-');
  const realDir = join(work, 'real');
  const symDir = join(work, 'sym');
  const danglingSym = join(work, 'dangling-sym');
  const regularFileParent = join(work, 'file-parent');
  mkdirSync(realDir);
  symlinkSync(realDir, symDir, 'dir');
  symlinkSync(join(work, 'does-not-exist-target'), danglingSym, 'dir');
  writeFileSync(regularFileParent, 'not a dir');

  const runHd = (action, settingsPath) => spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), action],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: settingsPath }, timeout: 10000 },
  );

  const rejectedPaths = [
    join(symDir, 'missing-hd.json'),
    join(symDir, 'missing-sub', 'missing-hd.json'),
    join(danglingSym, 'missing-hd.json'),
    join(danglingSym, 'missing-sub', 'missing-hd.json'),
    join(regularFileParent, 'missing-hd.json'),
  ];

  for (const action of ['status', 'detach', 'verify']) {
    for (const settingsPath of rejectedPaths) {
      const res = runHd(action, settingsPath);
      assert.equal(res.status, 1, `${action} should reject ${settingsPath}`);
      assert.match(res.stderr, /Unexpected file at HD settings path/, `${action} stderr for ${settingsPath}`);
      assert.doesNotMatch(res.stdout, /No managed HD library selected/);
    }
  }

  // Real parent (and real ancestor with missing subdir) still reports no managed library cleanly.
  for (const action of ['status', 'detach']) {
    for (const settingsPath of [
      join(realDir, 'missing-hd.json'),
      join(realDir, 'missing-sub', 'missing-hd.json'),
    ]) {
      const res = runHd(action, settingsPath);
      assert.equal(res.status, 0, `${action} should allow real path ${settingsPath}: ${res.stderr}`);
      assert.equal(res.stdout.trim(), 'No managed HD library selected.');
    }
  }
});

test('W10 generate-native-pins distinguishes syntax errors from duplicate-key/non-finite-number errors', t => {
  const work = makeTmp(t, 'w10-pins-json-');
  const looseDir = join(work, 'loose');
  mkdirSync(looseDir);

  const runPins = (args) => spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), ...args],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );

  const nonFiniteIdx = join(work, 'non-finite-idx.json');
  writeFileSync(nonFiniteIdx, '[1e309]\n');
  const nonFiniteIdxRes = runPins(['--base-indices', nonFiniteIdx, '--out-indices', join(work, 'out-idx-1.json')]);
  assert.equal(nonFiniteIdxRes.status, 1);
  assert.equal(nonFiniteIdxRes.stderr.trim(), 'Base indices contains invalid JSON number or duplicate key');

  const dupIdx = join(work, 'dup-idx.json');
  writeFileSync(dupIdx, '[{"name":"a.tre","name":"b.tre"}]\n');
  const dupIdxRes = runPins(['--base-indices', dupIdx, '--out-indices', join(work, 'out-idx-2.json')]);
  assert.equal(dupIdxRes.status, 1);
  assert.equal(dupIdxRes.stderr.trim(), 'Base indices contains invalid JSON number or duplicate key');

  const badIdx = join(work, 'bad-idx.json');
  writeFileSync(badIdx, '[{"broken":');
  const badIdxRes = runPins(['--base-indices', badIdx, '--out-indices', join(work, 'out-idx-3.json')]);
  assert.equal(badIdxRes.status, 1);
  assert.equal(badIdxRes.stderr.trim(), 'Base indices contains invalid JSON');

  const nonFiniteLoose = join(work, 'non-finite-loose.json');
  writeFileSync(nonFiniteLoose, '[1e309]\n');
  const nonFiniteLooseRes = runPins(['--loose-dir', looseDir, '--base-loose', nonFiniteLoose, '--out-loose', join(work, 'out-loose-1.json')]);
  assert.equal(nonFiniteLooseRes.status, 1);
  assert.equal(nonFiniteLooseRes.stderr.trim(), 'Base loose contains invalid JSON number or duplicate key');

  const dupLoose = join(work, 'dup-loose.json');
  writeFileSync(dupLoose, '[{"name":"a.iff","name":"b.iff"}]\n');
  const dupLooseRes = runPins(['--loose-dir', looseDir, '--base-loose', dupLoose, '--out-loose', join(work, 'out-loose-2.json')]);
  assert.equal(dupLooseRes.status, 1);
  assert.equal(dupLooseRes.stderr.trim(), 'Base loose contains invalid JSON number or duplicate key');

  const badLoose = join(work, 'bad-loose.json');
  writeFileSync(badLoose, '[{"broken":');
  const badLooseRes = runPins(['--loose-dir', looseDir, '--base-loose', badLoose, '--out-loose', join(work, 'out-loose-3.json')]);
  assert.equal(badLooseRes.status, 1);
  assert.equal(badLooseRes.stderr.trim(), 'Base loose contains invalid JSON');
});

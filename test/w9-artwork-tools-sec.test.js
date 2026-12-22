import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  linkSync,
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
import vm from 'node:vm';
import { downloadSpace, install } from '../tools/hd-library.mjs';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { stageArtwork } from '../tools/native-artwork.mjs';
import { release } from '../lib/hd-release.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);

const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

const SIX_TOOLS = [
  'export-native-artwork.mjs',
  'generate-native-pins.mjs',
  'hd-library.mjs',
  'index-release-artwork.mjs',
  'stage-release-artwork.mjs',
  'native-artwork.mjs',
];

function makeTmp(t, prefix = 'w9-artsec-') {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre5(seed = 1) {
  const indexOffset = 64;
  const sizeA = 24;
  const sizeB = 16;
  const bytes = indexOffset + sizeA + sizeB + 16;
  const buf = Buffer.alloc(bytes);
  buf.write('EERT5000', 0, 'latin1');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(sizeB, 28);
  for (let i = 36; i < bytes; i++) buf[i] = (seed * 37 + i * 13) & 0xff;
  return buf;
}

function makeMesh() {
  const data = Buffer.alloc(36, 9);
  data.write('FORM');
  data.writeUInt32BE(28, 4);
  data.write('MESH', 8);
  return data;
}

function artworkFixture(t) {
  const root = makeTmp(t, 'w9-export-');
  const app = join(root, 'app');
  const from = join(root, 'update');
  const to = join(root, 'public-art');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  writeFileSync(join(from, 'appearance/model.msh'), makeMesh());
  const staged = stageArtwork({ app, from });
  return { root, app, from, to, staged };
}

function extractRedactSecrets(fileName) {
  const src = readFileSync(TOOL(fileName), 'utf8');
  const lines = src.split('\n');
  const chunks = [];
  for (const fnName of ['safeText', 'redactSecrets']) {
    const start = lines.findIndex(line => line.startsWith(`function ${fnName}(`));
    if (start < 0) continue;
    let depth = 0;
    for (let i = start; i < lines.length; i++) {
      for (const ch of lines[i]) {
        if (ch === '{') depth++;
        if (ch === '}') depth--;
      }
      chunks.push(lines[i]);
      if (depth === 0 && i >= start) break;
    }
  }
  assert.ok(chunks.some(line => line.startsWith('function redactSecrets(')), `${fileName} missing redactSecrets`);
  chunks.push('redactSecrets');
  return vm.runInNewContext(chunks.join('\n'), Object.create(null), { filename: fileName });
}

test('W9 export-native-artwork ports owner-token/mode/sameNode locking, strict owner.json decoding, and generic SyntaxError CLI handling', t => {
  const f = artworkFixture(t);
  mkdirSync(f.to);

  // Dead-PID lock with owner token is recovered cleanly.
  const lock = join(f.to, '.export.lock');
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: 999999, startedAt: 1, token: randomUUID() }));
  assert.deepEqual(exportArtwork({ app: f.app, to: f.to }), f.staged);
  assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);

  // Invalid UTF-8 in owner.json fails closed (lock preserved, not recovered).
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), Buffer.from('{"pid":999999,"startedAt":1,"bad":"\xff"}', 'latin1'));
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Artwork export locked/);
  assert.equal(existsSync(lock), true);
  rmSync(lock, { recursive: true });

  // Duplicate JSON keys in owner.json fail closed (lock preserved, not recovered).
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), `{"pid":${process.pid},"pid":999999,"startedAt":1}`);
  assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Artwork export locked/);
  assert.equal(existsSync(lock), true);
  rmSync(lock, { recursive: true });

  // Corrupt active.json JSON yields generic 'Invalid JSON input.' in CLI without leaking snippet.
  const corruptTo = join(f.root, 'corrupt-art');
  mkdirSync(corruptTo);
  writeFileSync(join(corruptTo, 'active.json'), '{"version":"s3cr3tSnippet999"');
  const cliBadJson = spawnSync(
    process.execPath,
    [TOOL('export-native-artwork.mjs'), '--app', f.app, '--to', corruptTo],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(cliBadJson.status, 1);
  assert.equal(cliBadJson.stderr.trim(), 'Invalid JSON input.');
  assert.doesNotMatch(cliBadJson.stderr, /s3cr3tSnippet999/);

  // Source guards verify mode in same(), sameNode/ownerInfo/token handling, and fatal UTF-8 + parseUniqueJson.
  const src = readFileSync(TOOL('export-native-artwork.mjs'), 'utf8');
  assert.match(src, /const same = \(a, b\) => a && b && \['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs', 'nlink'\]/);
  assert.match(src, /const sameNode = \(a, b\) => a && b && a\.dev === b\.dev && a\.ino === b\.ino;/);
  assert.match(src, /new TextDecoder\('utf-8', \{ fatal: true, ignoreBOM: true \}\)/);
  assert.match(src, /parseUniqueJson\(UTF8_FATAL\.decode\(data\)\)/);
  assert.match(src, /function releaseLock\(handle\)/);
  assert.match(src, /tombOwner\?\.token !== ownerToken/);
  assert.match(src, /parsed\?\.token !== token/);
});

test('W9 generate-native-pins eliminates cross-open TOCTOU, enforces nlink===1n and MAX_PIN_FILE on both outputs, and sanitizes JSON SyntaxErrors', t => {
  const work = makeTmp(t, 'w9-pins-');

  // Hard-linked .tre archive in --hd-dir is rejected.
  const hdDir = join(work, 'hd');
  const extraDir = join(work, 'extra');
  mkdirSync(hdDir);
  mkdirSync(extraDir);
  const trePath = join(hdDir, 'full_hd_a.tre');
  writeFileSync(trePath, makeTre5(1));
  linkSync(trePath, join(extraDir, 'full_hd_a_hardlink.tre'));
  const treLinkRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--hd-dir', hdDir, '--out-indices', join(work, 'idx.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(treLinkRes.status, 1);
  assert.match(treLinkRes.stderr, /Not a regular file/);

  // Hard-linked --base-indices is rejected.
  const baseIdx = join(work, 'base-indices.json');
  writeFileSync(baseIdx, '[]\n');
  linkSync(baseIdx, join(extraDir, 'base-indices-link.json'));
  const baseIdxLinkRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', baseIdx, '--out-indices', join(work, 'idx2.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(baseIdxLinkRes.status, 1);
  assert.match(baseIdxLinkRes.stderr, /not a regular file/i);

  // Invalid JSON in --base-indices does not leak snippet.
  const badBaseIdx = join(work, 'bad-base-indices.json');
  writeFileSync(badBaseIdx, '[{"secret":"pinLeakToken888"');
  const badIdxRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', badBaseIdx, '--out-indices', join(work, 'idx3.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(badIdxRes.status, 1);
  assert.equal(badIdxRes.stderr.trim(), 'Base indices contains invalid JSON');
  assert.doesNotMatch(badIdxRes.stderr, /pinLeakToken888/);

  // Invalid JSON in --base-loose does not leak snippet.
  const looseDir = join(work, 'loose');
  mkdirSync(looseDir);
  const badBaseLoose = join(work, 'bad-base-loose.json');
  writeFileSync(badBaseLoose, '[{"secret":"looseLeakToken777"');
  const badLooseRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--base-loose', badBaseLoose, '--out-loose', join(work, 'loose.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(badLooseRes.status, 1);
  assert.equal(badLooseRes.stderr.trim(), 'Base loose contains invalid JSON');
  assert.doesNotMatch(badLooseRes.stderr, /looseLeakToken777/);

  // Hard-linked --base-loose is rejected.
  const baseLoose = join(work, 'base-loose.json');
  writeFileSync(baseLoose, '[]\n');
  linkSync(baseLoose, join(extraDir, 'base-loose-link.json'));
  const baseLooseLinkRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--base-loose', baseLoose, '--out-loose', join(work, 'loose2.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(baseLooseLinkRes.status, 1);
  assert.match(baseLooseLinkRes.stderr, /not a regular file/i);

  // Hard-linked loose root file is rejected.
  const looseFile = join(looseDir, 'defaultLights.iff');
  writeFileSync(looseFile, Buffer.alloc(16, 1));
  linkSync(looseFile, join(extraDir, 'defaultLights-link.iff'));
  const looseRootLinkRes = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--out-loose', join(work, 'loose3.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(looseRootLinkRes.status, 1);
  assert.match(looseRootLinkRes.stderr, /not a regular file/i);

  // Source guards: single-open readSliceFd, final lstat/realpath checks, nlink===1n,
  // BigInt size equality in --out-loose, unconditional MAX_PIN_FILE on both outputs.
  const src = readFileSync(TOOL('generate-native-pins.mjs'), 'utf8');
  assert.doesNotMatch(src, /function readSlice\(/);
  assert.match(src, /function readSliceFd\(/);
  assert.match(src, /fdBefore\.size !== BigInt\(bytes\)/);
  assert.match(src, /stat\.size !== BigInt\(bytes\)/);
  assert.match(src, /Buffer\.byteLength\(serialized\) > MAX_PIN_FILE/);
  assert.match(src, /Buffer\.byteLength\(looseSerialized\) > MAX_PIN_FILE/);
  assert.match(src, /err instanceof SyntaxError \? 'Invalid JSON input\.'/);
});

test('W9 hd-library enforces nlink===1n, parent realpathSync, safe COPYFILE_EXCL cleanup, activate close guard, and BigInt downloadSpace sum', async t => {
  const work = makeTmp(t, 'w9-hd-');
  const libDir = join(work, 'lib');
  const extraDir = join(work, 'extra');
  mkdirSync(libDir);
  mkdirSync(extraDir);

  // downloadSpace sums with BigInt(0n) without losing precision past MAX_SAFE_INTEGER.
  const big = downloadSpace(
    [{ bytes: Number.MAX_SAFE_INTEGER, offset: 0 }, { bytes: 10, offset: 0 }],
    4096n,
  );
  assert.equal(big.download, BigInt(Number.MAX_SAFE_INTEGER) + 10n);
  assert.equal(typeof big.growth, 'bigint');
  assert.equal(typeof big.peak, 'bigint');
  // Normal totals retain Number type for existing callers.
  assert.deepEqual(downloadSpace([{ bytes: 100, offset: 25 }], 1n), { download: 75, growth: 75n, peak: 175n });

  // Symlinked parent directory for --links is rejected cleanly.
  const realDir = join(work, 'real-links-dir');
  mkdirSync(realDir);
  const symDir = join(work, 'sym-links-dir');
  symlinkSync(realDir, symDir, 'dir');
  writeFileSync(join(realDir, 'links.json'), '{}');
  const symLinksRes = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'starter', '--to', libDir, '--links', join(symDir, 'links.json')],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'settings.json') }, timeout: 10000 },
  );
  assert.equal(symLinksRes.status, 1);
  assert.match(symLinksRes.stderr, /Invalid links file/);

  // Hard-linked --links file is rejected cleanly.
  const linksPath = join(realDir, 'hard-links.json');
  writeFileSync(linksPath, '{}');
  linkSync(linksPath, join(extraDir, 'hard-links-copy.json'));
  const hardLinksRes = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'starter', '--to', libDir, '--links', linksPath],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'settings.json') }, timeout: 10000 },
  );
  assert.equal(hardLinksRes.status, 1);
  assert.match(hardLinksRes.stderr, /Invalid links file/);

  // Hard-linked existing archive is rejected by install() via regular() nlink===1n check.
  const firstRow = release.starter[0];
  const archPath = join(libDir, firstRow.name);
  writeFileSync(archPath, Buffer.alloc(firstRow.bytes));
  linkSync(archPath, join(extraDir, 'arch-hardlink.tre'));
  await assert.rejects(
    () => install({ tier: 'starter', root: libDir, file: join(work, 'hd.json'), local: true, log: () => {} }),
    /Unexpected archive/,
  );

  // Source guards for nlink, copyFile fallback, activate finally handle.close(), and BigInt download sum.
  const src = readFileSync(TOOL('hd-library.mjs'), 'utf8');
  assert.match(src, /const regular = \(s, max\) => s\?\.isFile\(\) && s\.nlink === 1n && s\.size <= BigInt\(max\);/);
  assert.match(src, /final\.nlink !== 1n/);
  assert.match(src, /const postCreateCopyError = code => \['ENOSPC','EDQUOT','EIO','EFBIG','EPIPE','EREMOTEIO'\]\.includes\(code\);/);
  assert.match(src, /if \(!beforeCopy && postCreateCopyError\(copyError\?\.code\)\)/);
  assert.match(src, /if \(assertRealParent\(path, 'Unexpected file at archive path\.'\)\)/);
  assert.match(src, /if \(regular\(partial,row\.bytes\) && partial\.size < BigInt\(row\.bytes\)\) await unlink\(path\);/);
  assert.match(src, /let closeError;\s*if \(handle\) \{\s*try \{ await handle\.close\(\); \}\s*catch \(error\) \{ closeError = error; \}\s*\}/);
  assert.match(src, /let download = 0n,/);
});

test('W9 all 6 tools redact destination/apostrophe paths in linear time and use symlink-safe isMain guards', t => {
  const adversarial = [
    ['50k-path-prefix', ", read '/".repeat(6250)],
    ['50k-unclosed-path', ", read '/" + 'a'.repeat(49990)],
    ['50k-unclosed-repeat', ", read '/a ".repeat(4500)],
    ['50k-apostrophe-repeat', ", read '/" + "a'".repeat(25000)],
    ['50k-arrow-repeat', "-> '/".repeat(10000)],
    ['50k-arrow-unclosed', "-> '/a ".repeat(7000)],
    ['50k-quotes-spaces', ", read '/" + "   '".repeat(12500)],
  ];

  for (const fileName of SIX_TOOLS) {
    const redact = extractRedactSecrets(fileName);
    assert.equal(
      redact("ENOENT: no such file or directory, open '/var/private/secret.json'"),
      "ENOENT: no such file or directory, open '[PATH]'",
      fileName,
    );
    assert.equal(
      redact("ENOENT: no such file or directory, rename '/tmp/a/b' -> '/tmp/c/d'"),
      "ENOENT: no such file or directory, rename '[PATH]' -> '[PATH]'",
      fileName,
    );
    assert.equal(
      redact("EACCES: permission denied, copyfile 'C:\\Users\\bob's\\src' -> 'D:\\dst's\\out'"),
      "EACCES: permission denied, copyfile '[PATH]' -> '[PATH]'",
      fileName,
    );
    assert.equal(
      redact("ENOENT: no such file or directory, open '/home/o'reilly/secret.json'"),
      "ENOENT: no such file or directory, open '[PATH]'",
      fileName,
    );
    assert.equal(
      redact("ENOENT: no such file or directory, symlink '/a's/b' -> 'C:/c's/d'"),
      "ENOENT: no such file or directory, symlink '[PATH]' -> '[PATH]'",
      fileName,
    );
    assert.equal(redact("-> '/private/dest's/file'"), "-> '[PATH]'", fileName);

    // Warm up JIT before timing.
    redact("ENOENT: no such file or directory, rename '/a/b' -> '/c/d'");
    for (const [label, input] of adversarial) {
      const t0 = performance.now();
      const out = redact(input);
      const dt = performance.now() - t0;
      assert.equal(typeof out, 'string');
      assert.ok(dt < 15, `${fileName} ${label} took ${dt.toFixed(2)}ms (expected < 15ms)`);
    }
  }

  // Symlink-safe isMain: invoking tools through a symlink runs CLI handler (non-zero usage error).
  const symDir = makeTmp(t, 'w9-sym-');
  for (const [tool, expectedMsg] of [
    ['export-native-artwork.mjs', /Missing directory/],
    ['index-release-artwork.mjs', /Use --library/],
    ['stage-release-artwork.mjs', /Use --app/],
    ['native-artwork.mjs', /Use stage/],
  ]) {
    const linkPath = join(symDir, tool);
    symlinkSync(TOOL(tool), linkPath);
    const res = spawnSync(process.execPath, [linkPath], { encoding: 'utf8', env: CPU_ENV, timeout: 10000 });
    assert.equal(res.status, 1, `${tool} invoked via symlink did not execute CLI`);
    assert.match(res.stderr, expectedMsg, `${tool} via symlink`);
  }
});

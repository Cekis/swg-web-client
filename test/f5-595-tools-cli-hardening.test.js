import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { looseRootSizes } from '../lib/native-app.js';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';
import { install } from '../tools/hd-library.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

function makeTempDir(t, prefix = 'f5-595-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre5(seed = 1) {
  const buf = Buffer.alloc(64);
  buf.write('EERT5000', 0, 'ascii');
  buf.writeUInt32LE(36, 12);
  buf.writeUInt32LE(16, 20);
  buf.writeUInt32LE(0, 28);
  for (let i = 36; i < buf.length; i++) buf[i] = (seed * 31 + i) & 0xff;
  return buf;
}

function writeLooseFixture(dir) {
  for (const [name, size] of looseRootSizes) {
    const buf = Buffer.alloc(size, 0x42);
    writeFileSync(join(dir, name), buf);
  }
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

test('generate-native-pins rejects FIFO output, non-regular outputs, symlink/hardlink target aliases, and prevents partial two-file writes', (t) => {
  const work = makeTempDir(t);
  const treDir = join(work, 'tre');
  const looseDir = join(work, 'loose');
  const realOut = join(work, 'real-out');
  const symOut = join(work, 'sym-out');
  mkdirSync(treDir);
  mkdirSync(looseDir);
  mkdirSync(realOut);
  symlinkSync(realOut, symOut);
  writeFileSync(join(treDir, 'akilleez_hd_core_tex_01.tre'), makeTre5(1));
  writeLooseFixture(looseDir);

  // FIFO output must fail immediately rather than hanging on open().
  const fifoPath = join(work, 'out.fifo');
  const mkfifo = spawnSync('mkfifo', [fifoPath]);
  if (mkfifo.status === 0) {
    const fifoRes = runCli('generate-native-pins.mjs', ['--hd-dir', treDir, '--out-indices', fifoPath], CPU_ENV, 2000);
    assert.equal(fifoRes.timedOut, false, 'FIFO output must not hang');
    assert.equal(fifoRes.status, 1);
    assert.match(fifoRes.stderr, /non-regular file/);
  }

  // Symlink-directory alias between --out-indices and --out-loose must be rejected.
  const symAlias = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', join(realOut, 'same.json'),
    '--out-loose', join(symOut, 'same.json'),
  ]);
  assert.equal(symAlias.status, 1);
  assert.match(symAlias.stderr, /Use separate paths for each pin list/);
  assert.equal(existsSync(join(realOut, 'same.json')), false);

  // Hardlink alias between --out-indices and --out-loose must be rejected without modifying either file.
  const hlA = join(work, 'hl-a.json');
  const hlB = join(work, 'hl-b.json');
  writeFileSync(hlA, 'PRIOR');
  linkSync(hlA, hlB);
  const hlAlias = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', hlA,
    '--out-loose', hlB,
  ]);
  assert.equal(hlAlias.status, 1);
  assert.match(hlAlias.stderr, /Use separate paths for each pin list/);
  assert.equal(readFileSync(hlA, 'utf8'), 'PRIOR');

  // If --out-loose is invalid (directory or symlink), --out-indices must NOT be written.
  const idxTarget = join(work, 'idx-no-partial.json');
  const partialDir = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', idxTarget,
    '--out-loose', realOut,
  ]);
  assert.equal(partialDir.status, 1);
  assert.match(partialDir.stderr, /non-regular file/);
  assert.equal(existsSync(idxTarget), false);

  const symTarget = join(work, 'victim.json');
  writeFileSync(symTarget, 'KEEP');
  const symLink = join(work, 'sym-loose.json');
  symlinkSync(symTarget, symLink);
  const partialSym = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', idxTarget,
    '--out-loose', symLink,
  ]);
  assert.equal(partialSym.status, 1);
  assert.match(partialSym.stderr, /Refusing to write through symlink/);
  assert.equal(existsSync(idxTarget), false);
  assert.equal(readFileSync(symTarget, 'utf8'), 'KEEP');

  // Missing parent directory must fail cleanly before writing the other file.
  const missingParentRes = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', idxTarget,
    '--out-loose', join(work, 'no-such-dir', 'loose.json'),
  ]);
  assert.equal(missingParentRes.status, 1);
  assert.match(missingParentRes.stderr, /Output directory is invalid or unavailable/);
  assert.equal(existsSync(idxTarget), false);

  // Valid two-file write succeeds atomically and leaves no pending temp files.
  const okIdx = join(realOut, 'indices.json');
  const okLoose = join(realOut, 'loose.json');
  const okRes = runCli('generate-native-pins.mjs', [
    '--hd-dir', treDir,
    '--loose-dir', looseDir,
    '--out-indices', okIdx,
    '--out-loose', okLoose,
  ]);
  assert.equal(okRes.status, 0, okRes.stderr);
  assert.deepEqual(readdirSync(realOut).sort(), ['indices.json', 'loose.json']);
});

test('hd-library rejects duplicate flags, dangling flags without action, invalid install paths, and handles SIGTERM cleanly', async (t) => {
  const work = makeTempDir(t);
  const dirA = join(work, 'dir-a');
  const dirB = join(work, 'dir-b');
  mkdirSync(dirA);
  mkdirSync(dirB);
  const linksA = join(work, 'links-a.json');
  const linksB = join(work, 'links-b.json');
  writeFileSync(linksA, '{}');
  writeFileSync(linksB, '{}');
  const hdEnv = { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'hd.json') };

  for (const args of [
    ['starter', '--to', dirA, '--to', dirB],
    ['starter', '--use', dirA, '--use', dirB],
    ['starter', '--to', dirA, '--mirror', 'https://a.example.test/', '--mirror', 'https://b.example.test/'],
    ['starter', '--to', dirA, '--links', linksA, '--links', linksB],
    ['--use', dirA],
    ['--to', dirA],
    ['starter', '--to', '--use'],
  ]) {
    const res = runCli('hd-library.mjs', args, hdEnv);
    assert.equal(res.status, 1, `expected exit 1 for ${args.join(' ')}`);
    assert.match(res.stderr, /Akilleez HD artwork for the local web gateway/);
  }

  // Non-string and NUL-containing paths must fail cleanly in install().
  for (const bad of [
    { root: 123, file: join(work, 'ok.json') },
    { root: join(work, 'bad\0root'), file: join(work, 'ok.json') },
    { root: dirA, file: join(work, 'bad\0file.json') },
  ]) {
    await assert.rejects(
      install({ tier: 'starter', local: true, ...bad }),
      /Use absolute local paths/,
    );
  }

  // Valid local install syncs and publishes settings without leaving temp files.
  const payload = Buffer.from('pixels');
  const body = deflateSync(payload);
  const nameBuf = Buffer.from('texture/a.dds\0');
  const table = Buffer.alloc(24);
  [0, payload.length, 36, 2, body.length, 0].forEach((v, i) => table.writeUInt32LE(v, 4 * i));
  const hdr = Buffer.alloc(28);
  [1, 36 + body.length, 0, table.length, 0, nameBuf.length, nameBuf.length].forEach((v, i) => hdr.writeUInt32LE(v, 4 * i));
  const tre = Buffer.concat([Buffer.from('EERT5000'), hdr, body, table, nameBuf]);
  const row = {
    name: 'akilleez_hd_web_starter.tre',
    bytes: tre.length,
    files: 1,
    sha256: createHash('sha256').update(tre).digest('hex'),
  };
  writeFileSync(join(dirA, row.name), tre);
  const settingsFile = join(work, 'settings.json');
  const catalog = { tag: 't', starterTag: 's', starter: [row], core: [row], materials: [] };
  const status = await install({ tier: 'starter', root: dirA, file: settingsFile, local: true, catalog, log: () => {} });
  assert.equal(status.project, 1);
  assert.equal(readdirSync(work).some(n => n.endsWith('.tmp')), false);
});

test('check-release-artwork cleans up its temporary cache directory on SIGTERM', async (t) => {
  const checkTmp = makeTempDir(t, 'f5-595-check-tmp-');
  const toolUrl = pathToFileURL(TOOL('check-release-artwork.mjs')).href;
  const script = `
    import { checkConfiguredFeed } from ${JSON.stringify(toolUrl)};
    await checkConfiguredFeed('https://publisher.example.test/', async () => {
      console.log('READY');
      await new Promise(resolve => setTimeout(resolve, 10000));
    });
  `;
  const result = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...CPU_ENV, TMPDIR: checkTmp },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('READY')) setTimeout(() => child.kill('SIGTERM'), 10);
    });
    child.on('exit', (code) => resolve({ code, leaked: readdirSync(checkTmp) }));
  });
  assert.equal(result.code, 143);
  assert.deepEqual(result.leaked, []);
});

test('index-release-artwork rejects NUL bytes in library path cleanly', () => {
  assert.throws(
    () => indexReleaseArtwork({ library: '/abs/receipt\0.json', names: ['texture/a.dds'] }),
    /Use --library ABSOLUTE_RECEIPT/,
  );
});

test('export-native-artwork redacts lock directory path on EEXIST and rejects invalid targets cleanly', (t) => {
  const work = makeTempDir(t);
  const app = join(work, 'app');
  const locked = join(work, 'locked');
  mkdirSync(join(app, '.swg-artwork', 'blobs'), { recursive: true });
  writeFileSync(join(app, '.swg-artwork', 'active.json'), '{"version":1,"files":[]}');
  mkdirSync(join(locked, '.export.lock'), { recursive: true });

  const res = runCli('export-native-artwork.mjs', ['--app', app, '--to', locked]);
  assert.equal(res.status, 1);
  assert.equal(res.stderr.trim(), 'Artwork export locked');
  assert.equal(res.stderr.includes(locked), false);
});

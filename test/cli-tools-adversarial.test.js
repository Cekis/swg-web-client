import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import { install, remoteFor } from '../tools/hd-library.mjs';
import {
  parseOwnRoutes,
  scanDocs,
  scanOwnRoutes,
} from '../tools/native-repo-summary.mjs';
import {
  buildSummaryFromModule,
  formatMarkdown,
  main as renderGraphMain,
  summarizeRenderGraph,
} from '../tools/native-render-graph-summary.mjs';
import { percentile } from '../tools/native-bench.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = Object.freeze({
  hd: join(REPO_ROOT, 'tools', 'hd-library.mjs'),
  repo: join(REPO_ROOT, 'tools', 'native-repo-summary.mjs'),
  graph: join(REPO_ROOT, 'tools', 'native-render-graph-summary.mjs'),
  bench: join(REPO_ROOT, 'tools', 'native-bench.mjs'),
});

const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function makeTempDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

function runCli(scriptPath, args, env = CPU_ENV) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  return {
    status: res.status,
    signal: res.signal,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

function u32(...values) {
  const buf = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => buf.writeUInt32LE(v, 4 * i));
  return buf;
}

function tinyTre(name, data = Buffer.from('pixels')) {
  const body = deflateSync(data);
  const filename = Buffer.from(`${name}\0`);
  const table = u32(0, data.length, 36, 2, body.length, 0);
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32(1, 36 + body.length, 0, table.length, 0, filename.length, filename.length),
    body,
    table,
    filename,
  ]);
}

test('hd-library.mjs: remoteFor blocks path traversal, scheme downgrade, origin escape, credentials, query, and fragment in name', () => {
  const base = { mirror: 'https://cdn.example/files' };
  assert.equal(remoteFor(base, 'one.tre').href, 'https://cdn.example/files/one.tre');
  assert.equal(
    remoteFor(base, 'rori-riverbank-v1.bin.gz').href,
    'https://cdn.example/files/rori-riverbank-v1.bin.gz',
  );

  const attacks = [
    '',
    '.',
    '..',
    '../secret.tre',
    'sub/file.tre',
    '//evil.example/a.tre',
    '\\\\evil.example\\a.tre',
    'http://evil.example/a.tre',
    'file:///etc/passwd',
    'https://user:pass@evil.example/a.tre',
    'a.tre?token=leak',
    'a.tre#fragment',
    'a%2f..%2fsecret.tre',
    'a.tre\n',
  ];
  for (const name of attacks) {
    assert.throws(
      () => remoteFor(base, name),
      /Invalid archive name/,
      `remoteFor should reject ${JSON.stringify(name)}`,
    );
  }
});

test('hd-library.mjs: CLI rejects symlinked --links, symlinked SWG_HD_LIBRARY, prototype tier, and redacts corrupt JSON', async (t) => {
  const work = makeTempDir(t, 'swg-hd-adv-');
  const targetLinks = writeRel(work, 'real-links.json', '{"one.tre":"https://cdn.example/a?token=canary-secret"}');
  const symlinkLinks = join(work, 'sym-links.json');
  symlinkSync(targetLinks, symlinkLinks);

  const symLinksRes = runCli(
    TOOLS.hd,
    ['starter', '--to', join(work, 'dest'), '--links', symlinkLinks],
    { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'settings.json') },
  );
  assert.equal(symLinksRes.status, 1);
  assert.match(symLinksRes.stderr, /Invalid links file/);
  assert.equal(symLinksRes.stderr.includes('canary-secret'), false);

  const badJsonLinks = writeRel(work, 'bad-links.json', '{"one.tre":"https://cdn.example/?token=canary-secret');
  const badJsonRes = runCli(
    TOOLS.hd,
    ['starter', '--to', join(work, 'dest'), '--links', badJsonLinks],
    { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'settings.json') },
  );
  assert.equal(badJsonRes.status, 1);
  assert.match(badJsonRes.stderr, /Invalid JSON input/);
  assert.equal(badJsonRes.stderr.includes('canary-secret'), false);

  const realSettings = writeRel(work, 'real-settings.json', '{}');
  const symSettings = join(work, 'sym-settings.json');
  symlinkSync(realSettings, symSettings);
  const symSettingsRes = runCli(TOOLS.hd, ['status'], { ...CPU_ENV, SWG_HD_LIBRARY: symSettings });
  assert.equal(symSettingsRes.status, 1);
  assert.match(symSettingsRes.stderr, /Unexpected file at HD settings path/);

  const protoTier = runCli(TOOLS.hd, ['__proto__'], { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'none.json') });
  assert.equal(protoTier.status, 1);
  assert.match(protoTier.stderr, /Use starter, core or full/);

  const emptyEnv = runCli(TOOLS.hd, ['status'], { ...CPU_ENV, SWG_HD_LIBRARY: '' });
  assert.equal(emptyEnv.status, 1);
  assert.match(emptyEnv.stderr, /Set SWG_HD_LIBRARY to an absolute settings filename/);

  // Verify install() works end-to-end with regular local archive using O_NOFOLLOW reader.
  const tre = tinyTre('texture/foo.dds');
  const archive = { name: 'akilleez_hd_web_starter.tre', bytes: tre.length, files: 1, sha256: sha256(tre) };
  const root = join(work, 'lib');
  writeRel(root, archive.name, tre);
  const settingsFile = join(work, 'ok-settings.json');
  const catalog = { tag: 't', starterTag: 's', starter: [archive], core: [archive], materials: [] };
  const status = await install({ tier: 'starter', root, file: settingsFile, local: true, catalog, log: () => {} });
  assert.equal(status.project, 1);
  assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).tier, 'starter');
});

test('native-repo-summary.mjs: scanDocs catches symlink escapes, empty query-only targets, preserves ..notes.md, and avoids quadratic regex stall', (t) => {
  const work = makeTempDir(t, 'swg-repo-adv-');
  const outside = writeRel(work, 'outside.md', 'outside\n');
  const repo = join(work, 'repo');
  mkdirSync(join(repo, 'docs'), { recursive: true });
  writeRel(repo, '..notes.md', 'inside repo\n');
  symlinkSync(outside, join(repo, 'docs', 'escape-link.md'));
  writeRel(
    repo,
    'docs/index.md',
    [
      '[valid-dotdot](../..notes.md)',
      '[symlink-escape](escape-link.md)',
      '[query-only](?foo=bar)',
      '[nul-byte](foo%00bar.md)',
    ].join('\n'),
  );

  const res = scanDocs(repo);
  assert.equal(res.brokenLinkCount, 3);
  assert.deepEqual(
    res.brokenLinks.map((item) => [item.line, item.target, item.reason]),
    [
      [2, 'escape-link.md', 'escapes-repo-root'],
      [3, '?foo=bar', 'empty-target'],
      [4, 'foo%00bar.md', 'missing-target'],
    ],
  );

  // Linear-time link scanning on adversarial unclosed bracket / paren lines.
  const redosRepo = join(work, 'redos');
  writeRel(
    redosRepo,
    'docs/stress.md',
    `${'['.repeat(60_000)}x\n${'[a]('.repeat(30_000)}x\n`,
  );
  const t0 = performance.now();
  const stress = scanDocs(redosRepo);
  const elapsedMs = performance.now() - t0;
  assert.equal(stress.brokenLinkCount, 0);
  assert.ok(elapsedMs < 500, `scanDocs took ${elapsedMs.toFixed(1)} ms on adversarial markdown`);
});

test('native-repo-summary.mjs: parseOwnRoutes ignores commented OWN/]); and scanOwnRoutes rejects path traversal & symlink escape', (t) => {
  const commentedSrc = [
    "// const OWN = new Map([['fake.mjs', ['native/fake.mjs', 'text/javascript']]]);",
    'const OWN = new Map([',
    "  ['alpha.mjs', ['native/alpha.mjs', 'text/javascript']],",
    '  // historical note: old table closed with ]);',
    "  ['beta.mjs', ['native/beta.mjs', 'text/javascript']],",
    ']);',
  ].join('\n');

  const parsed = parseOwnRoutes(commentedSrc);
  assert.equal(parsed.found, true);
  assert.deepEqual(
    parsed.entries.map((e) => e.route),
    ['alpha.mjs', 'beta.mjs'],
  );

  const work = makeTempDir(t, 'swg-own-adv-');
  const outside = writeRel(work, 'outside.js', 'export const outside = true;\n');
  const repo = join(work, 'repo');
  writeRel(repo, 'README.md', '# root\n');
  writeRel(repo, 'public/native/ok.mjs', 'export const ok = true;\n');
  symlinkSync(outside, join(repo, 'public', 'native', 'sym-escape.mjs'));
  writeRel(
    repo,
    'lib/native-app.js',
    [
      'const OWN = new Map([',
      "  ['ok.mjs', ['native/ok.mjs', 'text/javascript']],",
      "  ['traverse.mjs', ['../README.md', 'text/plain']],",
      "  ['sym.mjs', ['native/sym-escape.mjs', 'text/javascript']],",
      ']);',
    ].join('\n'),
  );

  const scanned = scanOwnRoutes(repo);
  const byRoute = Object.fromEntries(scanned.routes.map((r) => [r.route, r.exists]));
  assert.deepEqual(byRoute, {
    'ok.mjs': true,
    'traverse.mjs': false,
    'sym.mjs': false,
  });
  assert.deepEqual(scanned.missingTargets, ['sym.mjs', 'traverse.mjs']);
});

test('native-render-graph-summary.mjs: blocks __proto__ pollution/drop, guards null entries, rejects string sizeBytes, and blocks symlink escape', async (t) => {
  const protoIssue = JSON.parse('{"__proto__":{"polluted":"yes"},"message":"boom"}');
  const protoSummary = buildSummaryFromModule({
    RENDER_GRAPH_V4_PASSES: [],
    TEXTURE_UNITS_V4: [],
    UBO_BINDINGS_V4: [
      { binding: 0, blockName: 'StrSize', status: 'active', sizeBytes: '64' },
    ],
    VRAM_BUDGETS_V4: {
      '1080p': {
        width: 1920,
        height: 1080,
        targets: [{ name: 't0', tier: '__proto__', bytes: 1024 }],
      },
    },
    validateGraphV4: () => ({ ok: false, errors: [protoIssue], warnings: [] }),
  });

  assert.equal(protoSummary.validation.errors[0].polluted, undefined);
  assert.equal(Object.hasOwn(protoSummary.validation.errors[0], '__proto__'), true);
  assert.equal(Object.hasOwn(protoSummary.vram.tiers[0].byTier, '__proto__'), true);
  assert.equal(protoSummary.vram.tiers[0].byTier['__proto__'].count, 1);
  assert.equal(protoSummary.vram.tiers[0].byTier['__proto__'].bytes, 1024);
  assert.equal(protoSummary.totals.activeUboBytes, 0);
  const md = formatMarkdown({ ...protoSummary, preset: '1080p' });
  assert.match(md, /`__proto__` \| 1 \| 1024/);

  for (const [label, patch, errRe] of [
    ['texture-null', { TEXTURE_UNITS_V4: [null] }, /Invalid texture unit entry at index 0/],
    ['ubo-null', { UBO_BINDINGS_V4: [null] }, /Invalid UBO binding entry at index 0/],
    [
      'target-null',
      { VRAM_BUDGETS_V4: { '1080p': { targets: [null] } } },
      /Invalid vram target entry at index 0/,
    ],
  ]) {
    assert.throws(
      () =>
        buildSummaryFromModule({
          validateGraphV4: () => ({ ok: true, errors: [], warnings: [] }),
          ...patch,
        }),
      errRe,
      `expected descriptive error for ${label}`,
    );
  }

  // Symlinked render-graph-v4.mjs escaping --root must be rejected without importing.
  const work = makeTempDir(t, 'swg-rg-adv-');
  const marker = join(work, 'executed-marker');
  const outsideMod = writeRel(
    work,
    'outside-rg.mjs',
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'pwned');\nexport function validateGraphV4() { return { ok: true, errors: [], warnings: [] }; }\n`,
  );
  const rgRoot = join(work, 'rg-root');
  mkdirSync(join(rgRoot, 'public', 'native'), { recursive: true });
  symlinkSync(outsideMod, join(rgRoot, 'public', 'native', 'render-graph-v4.mjs'));

  await assert.rejects(() => summarizeRenderGraph({ root: rgRoot }), /must not traverse symlinks/);
  assert.throws(() => readFileSync(marker), { code: 'ENOENT' });

  // Non-JSON-serializable BigInt in validateGraphV4().stats must exit 1 cleanly (no unhandled rejection).
  const bigRoot = join(work, 'big-root');
  writeRel(
    bigRoot,
    'public/native/render-graph-v4.mjs',
    'export function validateGraphV4() { return { ok: true, errors: [], warnings: [], stats: { big: 1n } }; }\n',
  );
  let out = '';
  let err = '';
  const code = await renderGraphMain(['--root', bigRoot, '--json'], {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
  });
  assert.equal(code, 1);
  assert.equal(err, '');
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.checkPassed, false);
  assert.match(parsed.error, /BigInt/i);
});

test('native-bench.mjs: percentile rejects NaN and single-dash flag values fail cleanly with exit 2', () => {
  assert.throws(() => percentile([1, 2, 3], Number.NaN), /Invalid percentile value: NaN/);

  for (const args of [
    ['--format', '-h'],
    ['--iterations', '-h'],
    ['--warmup', '-x'],
    ['--archive-bytes', '-z'],
  ]) {
    const res = runCli(TOOLS.bench, args);
    assert.equal(res.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /^native-bench: /);
  }
});

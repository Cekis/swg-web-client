import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs as parseSummaryArgs } from '../tools/flywheel-summary.mjs';
import { parseArgs as parseBenchArgs } from '../tools/native-bench.mjs';
import { parseArgs as parseGraphArgs } from '../tools/native-render-graph-summary.mjs';
import { parseArgs as parseDiagArgs } from '../tools/native-diag.mjs';
import { getParityCoverageSummary } from '../lib/parity/index.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

function runTool(relPath, args, cwd = REPO_ROOT) {
  const res = spawnSync(process.execPath, [join(REPO_ROOT, relPath), ...args], {
    cwd,
    env: CPU_ENV,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (res.error) throw res.error;
  return res;
}

test('docs/PARITY.md matches actual lib/parity/*.js file count, test suite count, and helper file list', () => {
  const parityDoc = readFileSync(join(REPO_ROOT, 'docs/PARITY.md'), 'utf8');
  const parityFiles = readdirSync(join(REPO_ROOT, 'lib/parity'))
    .filter((f) => f.endsWith('.js'))
    .sort();
  const parityTests = readdirSync(join(REPO_ROOT, 'test'))
    .filter((f) => f.startsWith('parity-') && f.endsWith('.test.js'))
    .sort();
  const cov = getParityCoverageSummary();

  assert.match(
    parityDoc,
    new RegExp(`\\(${parityFiles.length} JS files, unified dispatcher \`lib/parity/index\\.js\`\\) with ${parityTests.length} corresponding unit test suites`),
  );

  // Subsystem row must list protocol-simulator.js and world-bridge.js and total 14 files.
  const subRow = /^\| Subsystem stores, domain helpers & Tier-0 math \| (\d+) \| — \| (.+) \|$/m.exec(parityDoc);
  assert.ok(subRow, 'Expected Subsystem stores row in docs/PARITY.md');
  const listedHelpers = [...subRow[2].matchAll(/`([^`]+\.js)`/g)].map((m) => m[1]);
  assert.equal(Number(subRow[1]), listedHelpers.length, 'Subsystem count must match listed helper files');
  assert.ok(listedHelpers.includes('protocol-simulator.js'), 'docs/PARITY.md must list protocol-simulator.js');
  assert.ok(listedHelpers.includes('world-bridge.js'), 'docs/PARITY.md must list world-bridge.js');

  assert.match(parityDoc, new RegExp(`\\| ${cov.wireMessages} unique opcodes \\|`));
  assert.match(parityDoc, new RegExp(`\\| ${cov.controllerCodecs} unique \`CM_\\*\` codes \\|`));
  assert.match(parityDoc, new RegExp(`\\| ${cov.objectTags} object tags \\|`));
  assert.match(parityDoc, new RegExp(`\\| ${cov.uiMediatorModels} models \\|`));
});

test('native-repo-summary --check contract mentions OWN routes in USAGE and docs', () => {
  const help = runTool('tools/native-repo-summary.mjs', ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--check[\s\S]*OWN routes/i);

  const cliRef = readFileSync(join(REPO_ROOT, 'docs/TOOLS-CLI-REFERENCE.md'), 'utf8');
  const options = cliRef.split('### Check repository links and routes')[1]?.split(/^#/m)[0];
  assert.ok(options, 'expected repository checks in the command guide');

  const benchDoc = readFileSync(join(REPO_ROOT, 'docs/TESTING-AND-BENCH.md'), 'utf8');
  const steps = benchDoc.split('## Check the source tree')[1]?.split(/^#/m)[0];
  assert.ok(steps, 'expected source tree checks in the test guide');
  for (const section of [options, steps]) {
    assert.match(section, /`npm run native:summary`[^.\n]*`--check`/);
    assert.match(section, /(?:Success|Exit code `0`) requires/i);
    assert.match(section, /working local links/);
    assert.match(section, /no symlinks/);
    assert.match(section, /valid source mirrors/);
    assert.match(section, /`OWN` routes[^\n]*valid (?:backing )?files/);
  }
});

test('parseArgs helpers redact credentials and file URLs directly before throwing', () => {
  const credUrl = 'https://alice:s3cr3t@example.test/api?token=tok123';
  const fileUrl = 'file:///var/private/secret.json';
  const bareCred = 'bob:pw999@example.org';

  for (const fn of [
    () => parseSummaryArgs([`--limit=${credUrl}`]),
    () => parseSummaryArgs([`--${fileUrl}=`]),
    () => parseBenchArgs([`--iterations=${credUrl}`]),
    () => parseBenchArgs([`--format=${bareCred}`]),
    () => parseGraphArgs([`--preset=${credUrl}`]),
    () => parseDiagArgs([`--url=${fileUrl}`]),
    () => parseDiagArgs([bareCred]),
  ]) {
    assert.throws(fn, (err) => {
      assert.doesNotMatch(err.message, /s3cr3t|tok123|pw999|secret\.json/);
      assert.match(err.message, /\[REDACTED\]/);
      return true;
    });
  }
});

test('native-diag CLI redacts credentials, cookies, and file URLs in stderr with exit code 2', () => {
  const cases = [
    ['--url', 'https://alice:s3cr3t@example.test/x?token=tok123'],
    ['--url', 'file:///var/private/secret.json'],
    ['Cookie: session=abc123'],
    ['Authorization: Bearer tok987654'],
  ];
  for (const args of cases) {
    const res = runTool('tools/native-diag.mjs', args);
    assert.equal(res.status, 2, `expected exit 2 for ${args.join(' ')}`);
    assert.doesNotMatch(res.stderr, /s3cr3t|tok123|secret\.json|abc123|tok987654/);
    assert.match(res.stderr, /\[REDACTED\]/);
  }
});

test('flywheel-ship catches errors cleanly without stack traces and uses full redaction', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'f5-640-ship-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const shipSrc = readFileSync(join(REPO_ROOT, 'tools/flywheel-ship.mjs'), 'utf8');
  assert.match(shipSrc, /Proxy-Authorization/);
  assert.match(shipSrc, /Set-\)\?Cookie/);
  assert.match(shipSrc, /file:\\\/\\\//);
  assert.match(shipSrc, /try\s*\{\s*main\(\);\s*\}\s*catch/);

  const toolsDir = join(dir, 'tools');
  mkdirSync(toolsDir, { recursive: true });
  const shipCopy = join(toolsDir, 'flywheel-ship.mjs');
  copyFileSync(join(REPO_ROOT, 'tools/flywheel-ship.mjs'), shipCopy);

  const res = spawnSync(process.execPath, [shipCopy], {
    cwd: dir,
    env: { ...CPU_ENV, GIT_CEILING_DIRECTORIES: dir },
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (res.error) throw res.error;
  assert.equal(res.status, 1);
  assert.match(res.stderr, /flywheel:ship error:/);
  assert.doesNotMatch(res.stderr, /\n\s+at\s+/);
});

test('native-modules-check and native-diag entrypoints install promise rejection handlers', () => {
  const modulesSrc = readFileSync(join(REPO_ROOT, 'tools/native-modules-check.mjs'), 'utf8');
  assert.match(modulesSrc, /main\(\)\.then\([\s\S]*process\.stderr\.write\(`ERROR: \$\{redactSecrets\(/);

  const diagSrc = readFileSync(join(REPO_ROOT, 'tools/native-diag.mjs'), 'utf8');
  assert.match(diagSrc, /main\(\)\.then\([\s\S]*process\.stderr\.write\(`ERROR: \$\{redactSecrets\(/);
  assert.doesNotMatch(diagSrc, /process\.exitCode\s*=\s*await\s+main\(\)/);

  const evalSrc = readFileSync(join(REPO_ROOT, 'tools/flywheel-eval.mjs'), 'utf8');
  assert.doesNotMatch(evalSrc, /appendRegularFileUtf8\(historyPath,[\s\S]*?\)\s*\+\s*'\\n',\s*'utf8'\s*\);/);
});

test('package.json scripts all resolve cleanly and tools/native-diag.mjs error paths stay safe', () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
  const diagSrc = readFileSync(join(REPO_ROOT, 'tools/native-diag.mjs'), 'utf8');
  assert.match(diagSrc, /res\.on\('error',[\s\S]*SAFE_ERROR_RE\.test\(err\.code\)/);

  for (const [name, cmd] of Object.entries(pkg.scripts)) {
    const m = /(?:^|\s)((?:tools\/|server\.js)[^\s]+)/.exec(cmd);
    if (!m) continue;
    const rel = m[1];
    assert.ok(readFileSync(join(REPO_ROOT, rel)).length > 0, `script ${name} targets missing ${rel}`);
  }
});

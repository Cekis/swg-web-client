import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { activityGraphic } from '../tools/activity-graphic.mjs';
import { sanitizeFailureReason } from '../tools/check-release-artwork.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));

function baseActivityReport() {
  const bin = {
    commits: 2,
    added: 12,
    removed: 4,
    binaryFiles: 1,
    bulkCommits: 1,
    bulkLines: 10,
    testLines: 2,
    docLines: 1,
    otherLines: 3,
  };
  return {
    base: '0'.repeat(40),
    tip: 'f'.repeat(40),
    first: 1_700_000_000,
    last: 1_700_000_900,
    start: 1_699_999_200,
    binSeconds: 900,
    authorRate: 8,
    totals: { ...bin },
    bins: [{ ...bin }],
  };
}

test('activityGraphic enforces per-bin invariants and reconciles bin sums against totals', () => {
  const valid = baseActivityReport();
  const svg = activityGraphic(valid);
  assert.match(svg, /^<svg /);

  // Totals line-sum mismatch.
  assert.throws(() => activityGraphic({
    ...valid,
    totals: { ...valid.totals, otherLines: valid.totals.otherLines + 1 },
  }), /^Error: Invalid activity totals\.$/);

  // Per-bin added + removed safe-integer overflow.
  const halfPlus = Math.floor(Number.MAX_SAFE_INTEGER / 2) + 1;
  const overflowBin = {
    commits: 1,
    added: halfPlus,
    removed: halfPlus,
    binaryFiles: 0,
    bulkCommits: 0,
    bulkLines: 0,
    testLines: 0,
    docLines: 0,
    otherLines: 0,
  };
  assert.throws(() => activityGraphic({
    ...valid,
    bins: [overflowBin],
  }), /^Error: Invalid activity bins\.$/);

  // Per-bin bulkLines > added + removed.
  assert.throws(() => activityGraphic({
    ...valid,
    bins: [{ ...valid.bins[0], bulkLines: 17, otherLines: 0 }],
  }), /^Error: Invalid activity bins\.$/);

  // Per-bin bulkCommits > commits.
  assert.throws(() => activityGraphic({
    ...valid,
    bins: [{ ...valid.bins[0], bulkCommits: 3 }],
  }), /^Error: Invalid activity bins\.$/);

  // Per-bin line breakdown does not match added + removed.
  assert.throws(() => activityGraphic({
    ...valid,
    bins: [{ ...valid.bins[0], otherLines: 2 }],
  }), /^Error: Invalid activity bins\.$/);

  // Bin-sum overflow across two valid bins.
  const bigBin = {
    commits: 1,
    added: Number.MAX_SAFE_INTEGER,
    removed: 0,
    binaryFiles: 0,
    bulkCommits: 1,
    bulkLines: Number.MAX_SAFE_INTEGER,
    testLines: 0,
    docLines: 0,
    otherLines: 0,
  };
  assert.throws(() => activityGraphic({
    ...valid,
    totals: { ...bigBin },
    bins: [bigBin, { ...bigBin }],
  }), /^Error: Invalid activity bins\.$/);

  // Individually valid bins whose sum does not match totals.
  const b1 = {
    commits: 1, added: 6, removed: 0, binaryFiles: 0,
    bulkCommits: 0, bulkLines: 0, testLines: 2, docLines: 0, otherLines: 4,
  };
  const b2 = {
    commits: 1, added: 6, removed: 4, binaryFiles: 1,
    bulkCommits: 1, bulkLines: 10, testLines: 0, docLines: 0, otherLines: 0,
  };
  assert.throws(() => activityGraphic({
    ...valid,
    bins: [b1, b2],
  }), /^Error: Invalid activity totals\.$/);

  // Valid two-bin report whose sum matches totals exactly.
  const okTotals = {
    commits: 2, added: 12, removed: 4, binaryFiles: 1,
    bulkCommits: 1, bulkLines: 10, testLines: 2, docLines: 0, otherLines: 4,
  };
  const svg2 = activityGraphic({ ...valid, totals: okTotals, bins: [b1, b2] });
  assert.match(svg2, /2 commits/);
});

test('check-release-artwork sanitizeFailureReason preserves safe reason without leaking paths/secrets', () => {
  assert.equal(sanitizeFailureReason(null), 'Unknown error');
  assert.equal(sanitizeFailureReason(undefined), 'Unknown error');
  assert.equal(sanitizeFailureReason(new Error('Missing artwork directory.')), 'Missing artwork directory.');

  const causeErr = new TypeError('fetch failed', { cause: Object.assign(new Error('dns'), { code: 'ENOTFOUND' }) });
  assert.equal(sanitizeFailureReason(causeErr), 'fetch failed (ENOTFOUND)');

  const leaky = new Error(
    "Failed https://bob:pwSecret@priv.example.test/dir/file?token=tokSecret Authorization: Bearer hdrSecret " +
    "open '/home/alice/secret.json' C:\\Users\\bob\\key.pem\n    at Object.secretFrame (/home/alice/app.mjs:1:2)",
  );
  const cleaned = sanitizeFailureReason(leaky);
  assert.doesNotMatch(cleaned, /pwSecret|priv\.example\.test|tokSecret|hdrSecret|alice|bob|secret\.json|key\.pem|secretFrame|app\.mjs/);
  assert.match(cleaned, /\[URL\]/);
  assert.match(cleaned, /\[REDACTED\]/);

  const pathErr = new Error("ENOENT: no such file or directory, open '/home/alice/secret.json' C:\\Users\\bob\\key.pem");
  const cleanedPath = sanitizeFailureReason(pathErr);
  assert.doesNotMatch(cleanedPath, /alice|bob|secret\.json|key\.pem/);
  assert.match(cleanedPath, /ENOENT: no such file or directory, open '\[PATH\]' \[PATH\]/);

  const cookieErr = new Error('Set-Cookie: sid=cookSecret; HttpOnly X-Api-Key: keySecret api_key=paramSecret');
  const cleanedCookie = sanitizeFailureReason(cookieErr);
  assert.doesNotMatch(cleanedCookie, /cookSecret|keySecret|paramSecret/);

  // AssertionError with generatedMessage hides expected/actual dumps.
  try {
    assert.strictEqual('/home/secret/actual', '/home/secret/expected');
    assert.fail('should throw');
  } catch (err) {
    const msg = sanitizeFailureReason(err);
    assert.equal(msg, 'Assertion failed (strictEqual)');
    assert.doesNotMatch(msg, /secret|actual|expected/);
  }

  // AssertionError with custom message keeps sanitized message.
  try {
    assert.ok(false, 'Unexpected redirect to https://evil.example.test/a?sig=sigSecret');
    assert.fail('should throw');
  } catch (err) {
    const msg = sanitizeFailureReason(err);
    assert.equal(msg, 'Unexpected redirect to [URL]');
    assert.doesNotMatch(msg, /evil\.example\.test|sigSecret/);
  }

  // Linear-time guard on 50k adversarial inputs.
  for (const adv of ['a'.repeat(50000), 'a:'.repeat(25000), 'https://'.repeat(6250), '/'.repeat(50000)]) {
    const t0 = performance.now();
    const out = sanitizeFailureReason(adv);
    const dt = performance.now() - t0;
    assert.ok(out.length <= 200);
    assert.ok(dt < 100, `sanitizeFailureReason took ${dt.toFixed(1)} ms`);
  }

  // CLI --configured reports sanitized reason without leaking URL/query/host.
  const cli = spawnSync(process.execPath, ['tools/check-release-artwork.mjs', '--configured'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, SWG_NATIVE_ARTWORK_URL: 'https://user:pw@secret.example.test/updates?token=qSecret' },
    timeout: 10000,
  });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /^Check SWG_NATIVE_ARTWORK_URL, .*\([^)]+\)\n$/);
  assert.doesNotMatch(cli.stderr, /user|pw|secret\.example\.test|qSecret|updates/);
});

#!/usr/bin/env node
// Explicit opt-in integration check against the pinned public Theed members.
// No server, installed client, stock game files or player profile are needed.
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { statusArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex } from '../lib/native-release-artwork.js';

const arch = {
  name: 'texture/thed_overarch.dds', archive: 'akilleez_hd_web_starter.tre',
  bytes: 699192, method: 2, offset: 44933329, packed: 513379,
  sha256: '5a00f76218127f41edb1bf0e5452faf0037224c22409e23cbfbc712ab18661fa',
};
const starter = { version: 2, tag: 'akilleez-hd-starter.1', files: [arch] };
const core = { version: 2, tag: 'akilleez-hd-web-preview.1', files: [
  {
    name: 'appearance/mesh/thm_nboo_block_bldg_64x32_s01_l0.msh', archive: 'akilleez_hd_web_geometry_02.tre',
    bytes: 1576001, method: 2, offset: 943977880, packed: 1057871,
    sha256: '5e9b5f0ab7ef56a5f8bcf2d3d7ad423f2323fa103f8a15401417b7c93101bcb8',
  },
  {
    name: 'texture/thed_column_2tone.dds', archive: 'akilleez_hd_core_tex_14.tre',
    bytes: 699192, method: 2, offset: 1748894861, packed: 546012,
    sha256: '3d5df4c89fd31f4b475878ac798e65443a86d99cf4432a700e64b97d5aafe665',
  },
  { ...arch, archive: 'akilleez_hd_core_tex_14.tre', offset: 2003375243 },
] };

export function releaseScenario() {
  return structuredClone({ starter, core });
}

async function withTempDir(prefix, fn) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const cleanup = () => rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  const onSignal = signal => {
    try { cleanup(); } catch {}
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  let hasError = false;
  try {
    return await fn(root);
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    try { cleanup(); } catch (cleanupErr) { if (!hasError) throw cleanupErr; }
  }
}

export async function checkReleaseArtwork(download, log = console.log) {
  if (typeof download !== 'function' || typeof log !== 'function') throw Error('Invalid check handler.');
  const { starter, core } = releaseScenario();
  const empty = { ...core, files: [] };
  for (const index of [starter, core, empty]) parseReleaseIndex(index);
  return withTempDir('swg-release-check-', async root => {
    const results = [];
    async function step(name, index, expected, sizes, offline = false) {
      const seen = [];
      // Only the publisher's index is simulated. The gateway constructs and
      // verifies the actual GitHub requests. Recreate it before every step.
      const feed = createArtworkFeed(root, 'https://publisher.example.test/', async (url, options) => {
        if (url?.origin === 'https://publisher.example.test') {
          assert.equal(url.pathname, '/active.json');
          if (offline) throw Error('Offline check');
          return Response.json(index);
        }
        const result = await download(url, options);
        if (result?.status === 206) {
          const range = options?.headers?.Range;
          const [, a, b] = (typeof range === 'string' && /^bytes=(\d+)-(\d+)$/.exec(range)) || [];
          const start = Number(a), end = Number(b);
          assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start, 'Invalid byte range.');
          seen.push(end - start + 1);
        }
        return result;
      });
      const answer = await feed(() => {});
      assert.equal(answer.status, offline ? 'offline' : 'current');
      assert.deepEqual(statusArtwork({ app: answer.directory }), parseReleaseIndex(expected).selection);
      assert.deepEqual(seen.sort((a, b) => a - b), sizes);
      const count = expected.files.length;
      const bytes = seen.reduce((total, n) => total + n, 0);
      results.push({ name, count, bytes });
      log(name + ' · ' + count + ' selected · ' + bytes + ' archive bytes');
    }
    await step('Starter', starter, starter, [513379]);
    await step('Core additions', core, core, [546012, 1057871]);
    await step('Warm launch', core, core, []);
    await step('Offline launch', empty, core, [], true);
    await step('Withdraw', empty, empty, []);
    await step('Restore', core, core, []);
    return results;
  });
}

// Exercise the operator's actual HTTPS index in an isolated temporary cache.
// The same reader handles both a static folder and a GitHub release recipe.
export async function checkConfiguredFeed(source, request = fetch) {
  if (typeof source !== 'string' || !source || source.includes('\0')) throw Error('Missing artwork directory.');
  if (typeof request !== 'function') throw Error('Invalid request handler.');
  return withTempDir('swg-configured-check-', async root => {
    const results = [];
    let selected;
    for (const phase of ['cold', 'warm', 'offline']) {
      let calls = 0;
      const feed = createArtworkFeed(root, source, async (url, options) => {
        calls++;
        if (phase === 'offline') throw Error('Offline check');
        return request(url, options);
      });
      const answer = await feed(() => {});
      assert.equal(answer.status, phase === 'offline' ? 'offline' : 'current');
      const current = statusArtwork({ app: answer.directory });
      if (phase === 'cold') {
        selected = current;
      } else {
        // A fallback cannot masquerade as a successful warm launch. A
        // publisher change between the two reads requires a fresh check.
        assert.deepEqual(current, selected);
        assert.equal(calls, 1, 'Expected only the index lookup.');
      }
      results.push({
        phase, files: current.files.length,
        decodedBytes: current.files.reduce((n, item) => n + item.bytes, 0),
        requests: phase === 'offline' ? 0 : calls,
      });
    }
    return results;
  });
}

function cleanReasonText(input) {
  const raw = typeof input === 'string' ? input : (() => {
    try { return String(input ?? ''); } catch { return ''; }
  })();
  const bounded = raw.length > 4096 ? raw.slice(0, 4096) : raw;
  const firstLine = bounded.replace(/[\r\n]+/g, '\n').split('\n', 1)[0];
  const redacted = firstLine
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')
    .replace(/(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>)]*/gi, '[URL]')
    .replace(/(?<![^\s@:/'"`<>])[^\s@:/'"`<>]+:[^\s@:/'"`<>]+@/g, '[REDACTED]@')
    .replace(/((?:Authorization|Proxy-Authorization)\s*[:=]\s*)(?:(?:Basic|Bearer|Digest|Token|ApiKey)\s+)?[^\r\n]+/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Set-)?Cookie\s*[:=]\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/((?:X-Api-Key|Api-Key)\s*[:=]\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)=)[^&\s'"`<>#]+/gi, '$1[REDACTED]')
    .replace(/(^|[\s'"`(\[,;]|--)((?:token|access_token|auth|key|api_key|apikey|client_secret|password|passwd|pwd|secret|sig|signature|jwt|session|security_token|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^\s&'"`<>#,;\])]+/gi, '$1$2[REDACTED]')
    .replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s'"`<>)]*/g, '[PATH]')
    .replace(/(?:^|(?<=[\s'"`(=\[,;:]))\/[^\s'"`<>)]*/g, '[PATH]')
    .trim();
  return redacted.length > 200 ? redacted.slice(0, 197) + '...' : redacted;
}

export function sanitizeFailureReason(error) {
  if (error === null || error === undefined) return 'Unknown error';
  const rawCode = typeof error === 'object' && typeof error.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(error.code)
    ? error.code
    : '';
  const causeCode = typeof error === 'object' && error.cause && typeof error.cause === 'object' &&
      typeof error.cause.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(error.cause.code)
    ? error.cause.code
    : '';
  if (rawCode === 'ERR_ASSERTION' || (typeof error === 'object' && error?.name === 'AssertionError')) {
    const op = typeof error.operator === 'string' && /^[a-zA-Z0-9_]{1,24}$/.test(error.operator)
      ? error.operator
      : '';
    if (error.generatedMessage === false && typeof error.message === 'string' && error.message.trim()) {
      return cleanReasonText(error.message);
    }
    return op ? `Assertion failed (${op})` : 'Assertion failed';
  }
  const rawMessage = typeof error === 'string'
    ? error
    : (typeof error?.message === 'string' && error.message.trim()
      ? error.message
      : (typeof error?.name === 'string' && error.name.trim() ? error.name : 'Unknown error'));
  const cleaned = cleanReasonText(rawMessage);
  const codeTag = rawCode && !cleaned.includes(rawCode) ? rawCode : (causeCode && !cleaned.includes(causeCode) ? causeCode : '');
  if (codeTag) return cleaned ? `${cleaned} (${codeTag})` : codeTag;
  return cleaned || 'Unknown error';
}

const isMain = import.meta.main ?? (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  if (process.argv.length === 3 && process.argv[2] === '--configured') {
    try {
      const results = await checkConfiguredFeed(process.env.SWG_NATIVE_ARTWORK_URL);
      for (const row of results)
        console.log(row.phase + ' · ' + row.files + ' selected · ' + row.decodedBytes +
          ' decoded bytes · ' + row.requests + ' network requests');
      console.log('PASS configured artwork, cache reuse and offline fallback');
    } catch (error) {
      console.error(`Check SWG_NATIVE_ARTWORK_URL, the published index and its files. Retry if publication changed. (${sanitizeFailureReason(error)})`);
      process.exitCode = 1;
    }
  } else if (process.argv.length !== 3 || process.argv[2] !== '--github') {
    console.error('Use node tools/check-release-artwork.mjs --github for a temporary 2.02 MiB Theed download.');
    console.error('Use --configured to check a trusted SWG_NATIVE_ARTWORK_URL with a fresh cache.');
    process.exitCode = 2;
  } else {
    try {
      await checkReleaseArtwork(fetch);
      console.log('PASS GitHub ranges, digest validation, cache reuse, offline fallback and rollback');
    } catch (error) {
      console.error(`Release check failed. Check network access and pinned release availability. (${sanitizeFailureReason(error)})`);
      process.exitCode = 1;
    }
  }
}
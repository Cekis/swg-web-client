import { parseReleaseIndex, readBody, readReleaseMember } from './native-release-artwork.js';
import { parseUniqueJson, validateArtwork } from './native-artwork.js';
import { cacheArtwork, feedDirectory } from './native-artwork-store.js';

const FS_ERROR_CODE = /^E(?:ACCES|PERM|ROFS|NOSPC|NOTDIR|EXIST|ISDIR|LOOP|NOENT|INVAL|MFILE|NFILE|IO)$/;
// The page gives up on its manifest request after 15 s, and that time also has to
// cover the archive catalog and the check of the selected files. A launch waits
// this long for an update; the update itself may take until UPDATE_DEADLINE_MS.
const LAUNCH_WAIT_MS = 6000;
const UPDATE_DEADLINE_MS = 45000;
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function safeErrorText(error, stage) {
  if (stage === 'validate-index' && (error instanceof SyntaxError || error?.name === 'SyntaxError')) {
    return 'Invalid JSON index.';
  }
  let code = '';
  let name = 'Error';
  let raw = '';
  try {
    code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,24}$/.test(error.code) ? error.code : '';
    name = typeof error?.name === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(error.name) ? error.name : 'Error';
    raw = typeof error?.message === 'string' ? error.message : String(error ?? '');
  } catch {
    raw = '[unserializable]';
  }
  const clean = raw
    .slice(0, 4096)
    .replace(/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]*)/gi, url => {
      if (url.toLowerCase().startsWith('file://')) return 'file://[PATH]';
      const schemeEnd = url.indexOf('://') + 3;
      let rest = url.slice(schemeEnd);
      const slash = rest.search(/[/\\?#]/);
      const authority = slash >= 0 ? rest.slice(0, slash) : rest;
      const at = authority.lastIndexOf('@');
      if (at >= 0) rest = '[REDACTED]@' + rest.slice(at + 1);
      const qf = rest.search(/[?#]/);
      if (qf >= 0) rest = rest.slice(0, qf) + '[REDACTED]';
      return url.slice(0, schemeEnd) + rest;
    })
    .replace(/(?<![^\s@:/'"`<>])[^\s@:/'"`<>]+:[^\s@:/'"`<>]+@/g, '[REDACTED]@')
    .replace(/\b((?:proxy-)?authorization["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|digest|token)\s+)?[^\s,;'"`<>}]+/gi, '$1[REDACTED]')
    .replace(/\b((?:set-)?cookie["']?\s*[:=]\s*["']?)[^\r\n'"`<>]+/gi, '$1[REDACTED]')
    .replace(/\b(x-api-key["']?\s*[:=]\s*["']?)[^\s,;'"`<>}]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)=)[^&\s'"`<>#]+/gi, '$1[REDACTED]')
    .replace(/\b((?:access_)?token|auth|secret|(?:api_?)?key|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)(["']?\s*[:=]\s*["']?)[^&\s'"`<>#,;}]+/gi, '$1$2[REDACTED]')
    .replace(/(,\s*[a-z]{2,16}\s+)'(?:\/|[A-Za-z]:[\\/]|\\\\)[^']*'/gi, "$1'[PATH]'")
    .replace(/(->\s*)'(?:\/|[A-Za-z]:[\\/]|\\\\)[^']*'/g, "$1'[PATH]'")
    .replace(/(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s'"`<>]+/g, '[PATH]')
    .replace(/(?<![:\\/])\\\\[^\s'"`<>\\]+\\[^\s'"`<>]+/g, '[PATH]')
    .replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .slice(0, 200);
  return `${name}${code ? ` [${code}]` : ''}${clean ? `: ${clean}` : ''}`;
}

function classifyFeedError(stage, error, networkErrors) {
  if (error !== null && typeof error === 'object' && networkErrors.has(error)) return 'network';
  if (typeof error?.code === 'string' && FS_ERROR_CODE.test(error.code)) return 'local';
  if (error instanceof ReferenceError || error instanceof RangeError) return 'local';
  if (stage === 'cache-dir') return 'local';
  if (stage === 'validate-index') return 'validation';
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError' ||
      error?.message === 'Unexpected artwork response.') return 'network';
  if (stage === 'fetch-index' || stage === 'fetch-member') return 'network';
  return 'local';
}

async function fetchBytes(request, url, limit, signal) {
  signal?.throwIfAborted();
  const response = await request(url, {
    signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { 'Accept-Encoding': 'identity' },
  });
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    throw Error('Unexpected artwork response.');
  }
  return readBody(response, limit, signal);
}

// Only a local operator may set the feed. URLs in game files, launch requests,
// server packets and asset metadata cannot specify arbitrary download URLs.
export function createArtworkFeed(app, source, request = fetch) {
  let base;
  try {
    if (typeof source !== 'string' || source.includes('\0')) throw Error();
    base = new URL(source);
    if (base.protocol !== 'https:' || base.username || base.password ||
        base.href.includes('?') || base.href.includes('#')) throw Error();
    if (!base.pathname.endsWith('/')) base.pathname += '/';
  } catch { throw Error('Use an HTTPS artwork directory without credentials, query or fragment.'); }

  async function refresh(admit, task) {
    let directory;
    let stage = 'cache-dir';
    const networkErrors = new WeakSet();
    const errorStages = new WeakMap();
    const deadline = AbortSignal.timeout(UPDATE_DEADLINE_MS);
    const controller = new AbortController();
    const signal = AbortSignal.any([deadline, controller.signal]);
    try {
      directory = task.directory = feedDirectory(app, base.href);
      let ranges;
      stage = 'persist';
      await cacheArtwork(directory, async () => {
        let index;
        stage = 'fetch-index';
        try {
          index = await fetchBytes(request, new URL('active.json', base), 524288,
            AbortSignal.any([signal, AbortSignal.timeout(8000)]));
        } catch (error) {
          if (error !== null && typeof error === 'object') networkErrors.add(error);
          throw error;
        }
        stage = 'validate-index';
        const text = UTF8_FATAL.decode(index);
        const data = parseUniqueJson(text);
        let candidate;
        if (data !== null && typeof data === 'object' && !Array.isArray(data) &&
            Object.hasOwn(data, 'version') && data.version === 2) {
          ({ selection: candidate, ranges } = parseReleaseIndex(data));
        } else candidate = validateArtwork(data);
        admit(candidate.files);
        stage = 'persist';
        return candidate;
      }, async row => {
        const callStage = 'fetch-member';
        try {
          return ranges
            ? await readReleaseMember(request, ranges.get(row.name), signal)
            : await fetchBytes(request, new URL('blobs/' + row.sha256, base), row.bytes, signal);
        } catch (error) {
          if (error !== null && typeof error === 'object') {
            networkErrors.add(error);
            errorStages.set(error, callStage);
          }
          controller.abort(error);
          throw error;
        }
      });
      return { directory, status: 'current' };
    } catch (error) {
      // The gateway will check the last selection before serving a byte.
      const reportStage = (error !== null && typeof error === 'object' && errorStages.get(error)) || stage;
      const kind = classifyFeedError(reportStage, error, networkErrors);
      console.warn(`[artwork-feed] ${kind} error during ${reportStage}: ${safeErrorText(error, reportStage)}`);
      return { directory, status: 'offline' };
    } finally {
      controller.abort();
    }
  }

  let latest;
  function start(admit) {
    const task = { directory: undefined, overdue: false, done: undefined };
    latest = task;
    // refresh() reports every failure as a result, so nobody has to await done.
    task.done = refresh(admit, task).finally(() => { if (latest === task) latest = undefined; });
    return task;
  }

  return async function update(admit) {
    // Join an update that outlasted an earlier launch: starting over would discard
    // its downloads, and a large update would never finish. An update that no launch
    // has given up on yet is superseded as before (see cacheArtwork).
    const task = latest?.overdue ? latest : start(admit);
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(resolve, LAUNCH_WAIT_MS); });
    const result = await Promise.race([task.done, late]);
    clearTimeout(timer);
    if (result) return result;
    if (!task.overdue) {
      task.overdue = true;
      console.warn(`[artwork-feed] update still running after ${LAUNCH_WAIT_MS / 1000} s; ` +
        'launching with the files already verified');
    }
    // The finished update only adds blobs and switches the index, so this launch
    // keeps its files and a later one picks up the new selection.
    return { directory: task.directory, status: 'offline' };
  };
}
